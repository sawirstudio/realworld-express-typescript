-- Adminer 5.4.0 PostgreSQL 18.0 dump

DROP TABLE IF EXISTS "article_tags";
DROP SEQUENCE IF EXISTS article_tags_id_seq;
CREATE SEQUENCE article_tags_id_seq INCREMENT 1 MINVALUE 1 MAXVALUE 9223372036854775807 START 209 CACHE 1;

CREATE TABLE "public"."article_tags" (
    "id" bigint DEFAULT nextval('article_tags_id_seq') NOT NULL,
    "article_id" bigint NOT NULL,
    "tag_id" bigint NOT NULL,
    "created_at" timestamp(0),
    "updated_at" timestamp(0),
    CONSTRAINT "article_tags_pkey" PRIMARY KEY ("id")
)
WITH (oids = false);

CREATE UNIQUE INDEX article_tags_article_id_tag_id_unique ON public.article_tags USING btree (article_id, tag_id);


DROP TABLE IF EXISTS "articles";
DROP SEQUENCE IF EXISTS articles_id_seq;
CREATE SEQUENCE articles_id_seq INCREMENT 1 MINVALUE 1 MAXVALUE 9223372036854775807 START 158 CACHE 1;

CREATE TABLE "public"."articles" (
    "id" bigint DEFAULT nextval('articles_id_seq') NOT NULL,
    "title" character varying(255) NOT NULL,
    "slug" character varying(255) NOT NULL,
    "excerpt" text,
    "content" text,
    "user_id" bigint,
    "deleted_at" timestamp(0),
    "created_at" timestamp(0),
    "updated_at" timestamp(0),
    CONSTRAINT "articles_pkey" PRIMARY KEY ("id")
)
WITH (oids = false);

CREATE UNIQUE INDEX articles_slug_unique ON public.articles USING btree (slug);


DROP TABLE IF EXISTS "comments";
DROP SEQUENCE IF EXISTS comments_id_seq;
CREATE SEQUENCE comments_id_seq INCREMENT 1 MINVALUE 1 MAXVALUE 9223372036854775807 START 551 CACHE 1;

CREATE TABLE "public"."comments" (
    "id" bigint DEFAULT nextval('comments_id_seq') NOT NULL,
    "content" text NOT NULL,
    "article_id" bigint NOT NULL,
    "user_id" bigint NOT NULL,
    "deleted_at" timestamp(0),
    "created_at" timestamp(0),
    "updated_at" timestamp(0),
    CONSTRAINT "comments_pkey" PRIMARY KEY ("id")
)
WITH (oids = false);


DROP TABLE IF EXISTS "favorites";
DROP SEQUENCE IF EXISTS favorites_id_seq;
CREATE SEQUENCE favorites_id_seq INCREMENT 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1;

CREATE TABLE "public"."favorites" (
    "id" bigint DEFAULT nextval('favorites_id_seq') NOT NULL,
    "user_id" bigint NOT NULL,
    "article_id" bigint NOT NULL,
    "created_at" timestamp(0),
    "updated_at" timestamp(0),
    CONSTRAINT "favorites_pkey" PRIMARY KEY ("id")
)
WITH (oids = false);

CREATE UNIQUE INDEX favorites_user_id_article_id ON public.favorites USING btree (user_id, article_id);


DROP TABLE IF EXISTS "followers";
DROP SEQUENCE IF EXISTS followers_id_seq;
CREATE SEQUENCE followers_id_seq INCREMENT 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1;

CREATE TABLE "public"."followers" (
    "id" bigint DEFAULT nextval('followers_id_seq') NOT NULL,
    "user_id" bigint NOT NULL,
    "follower_id" bigint NOT NULL,
    "created_at" timestamp(0),
    "updated_at" timestamp(0),
    CONSTRAINT "followers_pkey" PRIMARY KEY ("id")
)
WITH (oids = false);

CREATE UNIQUE INDEX followers_follower_id_user_id ON public.followers USING btree (follower_id, user_id);


DROP TABLE IF EXISTS "personal_access_tokens";
DROP SEQUENCE IF EXISTS personal_access_tokens_id_seq;
CREATE SEQUENCE personal_access_tokens_id_seq INCREMENT 1 MINVALUE 1 MAXVALUE 9223372036854775807 START 15 CACHE 1;

CREATE TABLE "public"."personal_access_tokens" (
    "id" bigint DEFAULT nextval('personal_access_tokens_id_seq') NOT NULL,
    "tokenable_type" character varying(255) NOT NULL,
    "tokenable_id" bigint NOT NULL,
    "name" text NOT NULL,
    "token" character varying(64) NOT NULL,
    "abilities" text,
    "last_used_at" timestamp(0),
    "expires_at" timestamp(0),
    "created_at" timestamp(0),
    "updated_at" timestamp(0),
    CONSTRAINT "personal_access_tokens_pkey" PRIMARY KEY ("id")
)
WITH (oids = false);

CREATE INDEX personal_access_tokens_tokenable_type_tokenable_id_index ON public.personal_access_tokens USING btree (tokenable_type, tokenable_id);

CREATE UNIQUE INDEX personal_access_tokens_token_unique ON public.personal_access_tokens USING btree (token);

CREATE INDEX personal_access_tokens_expires_at_index ON public.personal_access_tokens USING btree (expires_at);


DROP TABLE IF EXISTS "tags";
DROP SEQUENCE IF EXISTS tags_id_seq;
CREATE SEQUENCE tags_id_seq INCREMENT 1 MINVALUE 1 MAXVALUE 9223372036854775807 START 23 CACHE 1;

CREATE TABLE "public"."tags" (
    "id" bigint DEFAULT nextval('tags_id_seq') NOT NULL,
    "name" character varying(255) NOT NULL,
    "created_at" timestamp(0),
    "updated_at" timestamp(0),
    CONSTRAINT "tags_pkey" PRIMARY KEY ("id")
)
WITH (oids = false);

CREATE UNIQUE INDEX tags_name_unique ON public.tags USING btree (name);


DROP TABLE IF EXISTS "users";
DROP SEQUENCE IF EXISTS users_id_seq;
CREATE SEQUENCE users_id_seq INCREMENT 1 MINVALUE 1 MAXVALUE 9223372036854775807 START 16 CACHE 1;

CREATE TABLE "public"."users" (
    "id" bigint DEFAULT nextval('users_id_seq') NOT NULL,
    "name" character varying(255) NOT NULL,
    "email" character varying(255),
    "email_verified_at" timestamp(0),
    "password" character varying(255),
    "bio" text,
    "image" text,
    "remember_token" character varying(100),
    "deleted_at" timestamp(0),
    "created_at" timestamp(0),
    "updated_at" timestamp(0),
    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
)
WITH (oids = false);


-- 2025-11-03 12:11:19 UTC