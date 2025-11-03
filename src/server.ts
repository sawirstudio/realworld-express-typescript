import bcrypt from 'bcryptjs'
import cors from 'cors'
import express, { type Express, type RequestHandler, Router } from 'express'
import helmet from 'helmet'
import postgres from 'postgres'
import crypto, { argon2 } from 'node:crypto'
import { crc32 } from 'node:zlib'
import z from 'zod'
import slugify from '@sindresorhus/slugify'
const sql = postgres(process.env['DATABASE_URL'] as string, {
    // debug: console.log
})
const app: Express = express()
app.use(cors())
app.use(express.json())
app.use(express.urlencoded({extended: true}))
app.use(helmet())
app.get('/up', (req, res) => {
    res.send('OK')
})

interface Collection<T> {
    data: T[]
    meta: {
        current_page: number;
		from: number;
		last_page: number;
		per_page: number;
		to: number;
		total: number;
    }
};
interface Tag {
    id: number
    name: string
}
interface Comment {
    content: string
    author: User
    created_at: string
}
interface User {
    id: number
    name: string
    email: string
    bio?: string
    image?: string
    password?: string
}
interface Article {
    id: number
    title: string
    slug: string
    excerpt?: string
    content?: string
    author: User
    user_id: number
}
interface PersonalAccessToken {
    id: number
}

const api = Router()
api.use(async (req, res, next) => {
    if (req.headers.authorization) {
        const [id, plainTextToken] = req.headers.authorization.replace('Bearer ', '').split('|')
        if (!!id && !!plainTextToken) {
            const token = crypto.hash('sha256', plainTextToken)
            const [user] = await sql<[User]>`
            select users.* from personal_access_tokens
            left join users
            on users.id = personal_access_tokens.tokenable_id
            where personal_access_tokens.id = ${id}
                and personal_access_tokens.token = ${token}`
            if (user) {
                res.locals['user'] = user
            }
        }
    }
    next()
})
const authMiddleware: RequestHandler = (req, res, next) => {
    if (res.locals['user']) {
        next()
        return
    }
    res.status(401).json({
        message: 'Unauthenticated'
    })
}
api.post('/personal-access-tokens', async (req, res) => {
    const [user] = await sql<[User]>`select id, password from users where email = ${req.body.email}`
    if (!user || !bcrypt.compareSync(req.body.password, user.password!)) {
        res.status(422).json({
            message: 'Email or password is wrong',
            error: {email: ['Email or password is wrong']}
        })
    }
    const tokenEntropy = crypto.randomBytes(40).toString('hex')
    const crc32b = crc32(tokenEntropy).toString(16)
    const plainTextToken = tokenEntropy + crc32b
    const token = crypto.hash('sha256', plainTextToken)
    const [personalAccessToken] = await sql<[PersonalAccessToken]>`insert into personal_access_tokens
    (token, abilities, expires_at, tokenable_type, tokenable_id, created_at, updated_at)
    values
    (${token}, ${['*']}, null, 'App\\Model\\User', ${user.id}, now(), now())
    returning id`
    res.json({
        token: [personalAccessToken.id, plainTextToken].join('|')
    })
})
api.delete('/personal-access-token', authMiddleware, async (req, res) => {
    if (req.headers.authorization) {
        const [id, plainTextToken] = req.headers.authorization.split('|')
        if (!!id && !!plainTextToken) {
            await sql`delete from personal_access_tokens where id = ${id}`
        }
    }
    res.status(204).send()
})
api.get('/tags', async (req, res) => {
    const perPage = parseInt(req.query['per_page']?.toString() ?? '15')
    const page = parseInt(req.query['page']?.toString() ?? '1')
    const offset = (page - 1) * perPage
    const [data] = await sql<[Collection<Tag>]>`with m as (
        select ${page} as current_page, ${perPage} as per_page,count(*) as total from tags
    ),
    d as (
        select coalesce(json_agg(t.name), '[]') data from (select name from tags limit ${perPage} offset ${offset}) t
    )
    select
        d.data,
        json_build_object(
            'total', m.total::numeric,
            'current_page', m.current_page::numeric,
            'per_page', m.per_page::numeric,
            'last_page', (ceil(m.total::numeric/m.per_page::numeric))::numeric
        ) meta
    from d cross join m`
    res.json(data)
})

api.get('/articles', async (req, res) => {
    const perPage = parseInt(req.query['per_page']?.toString() ?? '15')
    const page = parseInt(req.query['page']?.toString() ?? '1')
    const authorId = req.query['author']?.toString() ?? ''
    const tag = req.query['tag']?.toString() ?? ''
    const isFeed = parseInt(req.query['feed']?.toString() ?? '0') === 1
        && !!res.locals['user']
    const offset = (page - 1) * perPage
    const [data] = await sql`
    with m as (
        select
            ${page} as current_page,
            ${perPage} as per_page,
            count(*) as total
        from articles
        where articles.deleted_at is null
            ${!isFeed
                ? sql``
                : sql`and exists(
                    select * from users
                    where users.deleted_at is null
                    and users.id = articles.user_id
                    and exists (
                        select * from followers
                        where followers.user_id = users.id
                        and followers.follower_id = ${res.locals['user']['id']}
                    )
                )`
            }
            ${tag ? sql`
                and exists(
                    select tag_id
                    from article_tags
                    where article_tags.article_id = articles.id
                    and exists(
                        select name from tags
                        where tags.name = ${tag}
                        and article_tags.tag_id = tags.id
                    )
            )` : sql``}
            ${authorId ? sql`
                and exists(
                    select name from users
                    where users.deleted_at is not null
                    and users.name = ${authorId}
                )
            ` : sql``}
    ),
    a as (
        select coalesce(json_agg(a), '[]'::json) as data
        from (
            select
                title,
                slug,
                excerpt,
                content,
                (select exists (select * from favorites where articles.id = favorites.article_id and favorites.user_id = ${res.locals['user']?.['id'] ?? 0 })) favorited,
                (select count(*) from favorites where articles.id = favorites.article_id) favorites_count,
                (select json_agg (t.name) from (select name from tags where tags.id in (select tag_id from article_tags where article_tags.article_id = articles.id))t) tags,
                (select to_json(u) from (select name, bio, image, (select exists(select * from followers where user_id = users.id and follower_id = ${res.locals['user']?.['id'] ?? 0})) as following from users where users.id = articles.user_id)u) author
            from articles
            where articles.deleted_at is null
            ${tag ? sql`and exists(
                select tag_id from article_tags
                where article_tags.article_id = articles.id
                and exists(
                    select name from tags
                    where tags.name = ${tag}
                    and article_tags.tag_id = tags.id
                )
            )` : sql``}
            ${authorId ? sql`
                and exists(
                    select name from users
                    where users.deleted_at is not null
                    and users.name = ${authorId}
                )
            ` : sql``}
            limit ${perPage} offset ${offset}
        ) a
    )
    select
    a.data, json_build_object(
        'total', m.total::numeric,
        'current_page', m.current_page::numeric,
        'per_page', m.per_page::numeric,
        'last_page', (ceil(m.total::numeric/m.per_page::numeric))::numeric
    ) meta
    from m cross join a
    `
    res.json(data)
})

api.post('/articles', authMiddleware, async (req, res) => {
    const validator = z.object({
        title: z.string().min(1),
        excerpt: z.string().nullish(),
        content: z.string().nullish(),
        tags: z.string().array().nullish(),
    })
    const {data:safeData, error} = validator.safeParse(req.body)
    if (error) {
        res.status(422).json(z.treeifyError(error))
        return
    }

    const a = {
        ...safeData,
        user_id: res.locals['user'].id,
        slug: slugify(safeData.title),
    }

    const data = await sql.begin(async (sql) => {
        const [record] = await sql<[Article]>`
        insert into articles
        (title, slug, excerpt, content, user_id, created_at, updated_at)
        values
        (${a.title!}, ${a.slug}, ${a.excerpt ?? sql`null`}, ${a.content ?? sql`null`}, ${a.user_id}, now(), now())
        returning id, title, slug, excerpt, content`
        if (safeData.tags?.length ?? 0 > 0) {
            await sql`
            with t as (
                insert into tags
                ${sql(safeData.tags!.map((tag) => ({name: tag, created_at: sql`now()`, updated_at: sql`now()`})))}
                on conflict (name)
                do nothing
                returning id, name
            ),
            data as (
                select ${record.id}::bigint as article_id, tags.id as tag_id
                from tags
                where tags.name in ${sql(safeData.tags!)}
            )
            merge into article_tags using data
            on  article_tags.article_id = data.article_id
            and article_tags.tag_id = data.tag_id
            when not matched then
            insert (article_id, tag_id, created_at, updated_at)
            values (data.article_id, data.tag_id, now(), now())
            when not matched by source and article_tags.article_id = ${record.id}
            then delete;`
        }
        return record
    })

    res.status(201).json({ data })
})

api.put('/articles/:id', authMiddleware, async (req, res) => {
    const id = req.params['id']!
    const [record] = await sql<[Article]>`select id
    from articles
    where articles.deleted_at is null
    and articles.slug = ${id}
    and articles.user_id = ${res.locals['user']['id']}`
    if (!record) {
        res.status(404).send()
        return;
    }
    const validator = z.object({
        title: z.string().min(1),
        excerpt: z.string().nullish(),
        content: z.string().nullish(),
        tags: z.string().array().nullish(),
    })
    const {data: safeData, error} = validator.safeParse(req.body)
    if (error) {
        res.status(422).json(z.treeifyError(error))
        return
    }
    const a = {
        ...safeData,
        user_id: res.locals['user'].id,
        slug: slugify(safeData.title),
    }
    const updated = await sql.begin(async (sql) => {
        if (safeData.tags?.length ?? 0 === 0) {
            await sql`delete from article_tags where article_id = (select articles.id from articles where articles.slug = ${id})`
        } else {
            await sql`with t as (
                insert into tags
                ${sql(safeData.tags!.map((tag) => ({name: tag, created_at: sql('now()'), updated_at: sql(`now()`)})))}
                on conflict (name)
                do nothing
                returning id, name
            ),
            data as (
                select ${record.id}::bigint as article_id, id as tag_id from tags where tags.name in ${sql(safeData.tags!)}
            )
            merge into article_tags
            using data
            on  article_tags.article_id = data.article_id
            and article_tags.tag_id = data.tag_id
            when not matched then
            insert (article_id, tag_id, created_at, updated_at) values (data.article_id, data.tag_id, now(), now())
            when not matched by source and article_tags.article_id = ${record.id} then
            delete;
            `
        }
        const [updated] = await sql<[Article]>`update articles
            set title = ${a.title},
                slug = ${a.slug},
                excerpt = ${a.excerpt ?? sql`null`},
                content = ${a.content ?? sql`null`},
                updated_at = now()
            where articles.slug = ${id}
            returning title, slug, excerpt, content, updated_at
        `
        return updated
    })
    res.status(201).json({data: updated})
})

api.delete('/articles/:id', authMiddleware, async (req, res) => {
    const id = req.params['id']!
    const [record] = await sql<[Article]>`select user_id from articles
    where articles.deleted_at is null
    and articles.slug = ${id}
    and articles.user_id = ${res.locals['user']['id']}`
    if (!record) {
        res.status(404).send()
        return;
    }
    await sql`update articles set deleted_at = now() where articles.slug = ${id}`
    res.status(204).send()
})

api.get('/articles/:id', async (req, res) => {
    const id = req.params['id']
    const [data] = await sql<[{data: Article}]>`
    select to_json(a) as data
    from (
        select
            title,
            slug,
            excerpt,
            content,
            (select exists (select * from favorites where articles.id = favorites.article_id and favorites.user_id = ${res.locals['user']?.['id'] ?? 0 })) favorited,
                (select count(*) from favorites where articles.id = favorites.article_id) favorites_count,
            (select json_agg (t.name) from (select name from tags where tags.id in (select tag_id from article_tags where article_tags.article_id = articles.id))t) tags,
            (select to_json(u) from (select name, bio, image, (select exists(select * from followers where user_id = users.id and follower_id = ${res.locals['user']?.['id'] ?? 0})) as following from users where users.id = articles.user_id)u) author
        from articles
        where articles.slug = ${id}
        and articles.deleted_at is null
    ) a
    `
    if (!data) {
        res.status(404).send()
        return
    }
    res.json(data)
})

api.get('/articles/:id/comments', async (req, res) => {
    const perPage = parseInt(req.query['per_page']?.toString() ?? '15')
    const page = parseInt(req.query['page']?.toString() ?? '1')
    const offset = (page - 1) * perPage
    const id = req.params.id
    const [data] = await sql<[Collection<Comment>]>`with m as (
        select
        ${perPage} as per_page,
        ${page} as current_page,
        count(*) as total
        from comments
        where
            comments.deleted_at is null
            exists(select id from articles where articles.slug = ${id} and articles.id = comments.article_id)
    ),
    c as (
        select json_agg(c) as data from
        (select
            content,
            created_at,
            (select to_json(u) from (select name, email, bio, image from users where comments.user_id = users.id)u) as author
        from comments
        where
            comments.deleted_at is null
            exists(select id from articles where articles.slug = ${id} and articles.id = comments.article_id)
        limit ${perPage} offset ${offset})
        as c
    )
    select c.data, json_build_object(
        'total', m.total::numeric,
        'current_page', m.current_page::numeric,
        'per_page', m.per_page::numeric,
        'last_page', (ceil(m.total::numeric/m.per_page::numeric))::numeric
    ) meta from c cross join m`
    res.json(data)
})
api.post('/article/:id/comments', authMiddleware, async(req, res) => {
    const id = req.params['id']!
    const validator = z.object({
        content: z.string().min(1),
    })
    const {data: safeData, error} = validator.safeParse(req.body)
    if (error) {
        res.status(422).json(z.treeifyError(error))
        return
    }

    const [record] = await sql<[Comment]>`insert into comments
    (content, user_id, article_id, created_at, updated_at)
    values
    (${safeData.content}, ${res.locals['user']['id']}, ${id}, now(), now())
    returning id, content, created_at, updated_at`

    res.status(201).json({data: record})
})

api.put('/comments/:id', authMiddleware, async (req, res) => {
    const id = req.params['id']!
    const [record] = await sql<[Comment]>`select id from comments
    where comments.deleted_at is null
    and comments.user_id = ${res.locals['user']['id']}
    and comments.id = ${id}`
    if (!record) {
        res.status(404).send()
        return
    }
    const validator = z.object({
        content: z.string().min(1),
    })
    const safeData = validator.parse(req.body)
    const [updated] = await sql<[Comment]>`update comments set
        content = ${safeData.content}
        where comments.id = ${id}
        returning id, content, updated_at`

    res.status(201).json({data: updated})
})

api.delete('/comments/:id', authMiddleware, async (req, res) => {
    const id = req.params['id']!
    const [record] = await sql<[Comment]>`delete from comments
    where comments.deleted_at is null
    and comments.user_id = ${res.locals['user']['id']}
    and comment.id = ${id}
    returning id`
    if (!record) {
        res.status(404).send()
        return
    }
    res.status(204).send()
})

api.post('/articles/:id/favorites', authMiddleware, async (req, res) => {
    const id = req.params['id']!
    await sql`insert into favorites
    (article_id, user_id, created_at, updated_at)
    values
    (${id}, ${res.locals['user']['id']}, now(), now())
    on conflict (article_id, user_id)
    do nothing`
    res.status(204).send()
})
api.post('/articles/:id/unfavorite', authMiddleware, async (req, res) => {
    const id = req.params['id']!
    await sql`delete from favorites
    where article_id = ${id}
    and user_id = ${res.locals['user']['id']}`
    res.status(204).send()
})

api.get('/profiles/:id', async (req, res) => {
    const id = req.params['id'].replace('celeb_', '')
    const [record] = await sql<[{data: User}]>`select to_json(u) as data from (
    select name, bio, image,
    (select exists (select * from followers where user_id = users.id and follower_id = ${res.locals['user']?.['id'] ?? 0})) as following
    from users
    where users.deleted_at is null
    and name = ${id}) u`
    if (!record) {
        res.status(404).send()
        return
    }
    res.json(record)
})
api.post('/profiles/:id/follow', authMiddleware, async (req, res) => {
    const id = req.params['id']
    await sql`insert into followers
    (user_id, follower_id, created_at, updated_at)
    values
    (${id}, ${res.locals['user']['id']}, now(), now())`
    res.status(204).send()
})
api.post('/profiles/:id/unfollow', authMiddleware, async (req, res) => {
    const id = req.params['id']
    await sql`delete from followers
    where user_id = ${id}
    and follower_id = ${res.locals['user']['id']}`
    res.status(204).send()
})
api.post('/users', async (req, res) => {
    const validator = z.object({
        name: z.string().min(1).trim().refine(async (data) => {
            const [record] = await sql<[{exists: boolean}]>`select exists(select * from users where name = ${data})`
            return !record.exists
        }, { error: 'Name has been registered'}),
        email: z.email().min(1).trim().refine(async (data) => {
            const [record] = await sql<[{exists: boolean}]>`select exists(select * from users where email = ${data})`
            return !record.exists
        }, { error: 'Email has been registered'}),
        password: z.string().min(8).trim(),
        password_confirmation: z.string().min(8).trim(),
    }).refine((data) => data.password === data.password_confirmation, {
        error: 'The password confirmation does not match.',
        path: ['password_confirmation'],
    })
    const {data:safeData, error} = await validator.safeParseAsync(req.body)
    if (error) {
        res.status(422).json(z.treeifyError(error))
        return
    }
    const password = bcrypt.hashSync(safeData.password, 12)

    const tokenEntropy = crypto.randomBytes(40).toString('hex')
    const crc32b = crc32(tokenEntropy).toString(16)
    const plainTextToken = tokenEntropy + crc32b
    const token = crypto.hash('sha256', plainTextToken)

    const [data] = await sql`
    begin;
    with u as (
        insert into users
        (name, email, password, created_at, updated_at)
        values
        (${safeData.name}, ${safeData.email}, ${password}, now(), now())
        returning id, name, email, bio, image
    ),
    tok as (
        insert into personal_access_tokens
        (token, abilities, expires_at, tokenable_type, tokenable_id, created_at, updated_at)
        values
        (${token}, ${['*']}, null, 'App\\Model\\User', u.id, now(), now())
        returning id
    )
    select u.name, u.email, u.bio, u.image, tok.id as token from u cross join tok;
    commit;`
    res.json(data)
})
api.put('/user', authMiddleware, async (req, res) => {
    const validator = z.object({
        name: z.string().min(1),
        bio: z.string().nullish(),
        image: z.url().nullish(),
    })
    const {data: safeData, error} = await validator.safeParseAsync(req.body)
    if (error) {
        return res.status(422).json(z.treeifyError(error))
    }
    const [data] = await sql<[User]>`update users set
        name = ${safeData.name}
        bio = ${safeData.bio ?? sql`null`}
        image = ${safeData.image ?? sql`null`}
        where id = ${res.locals['user']['id']}
        returning id, name, bio, image`
    res.status(201).send({data})
})
api.get('/user', authMiddleware, async (req, res) => {
    res.json({data: res.locals['user']})
})

app.use('/api', api)

export default app