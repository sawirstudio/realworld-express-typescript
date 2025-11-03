import app from './server'

const server = app.listen(8000, () => {
    console.log('listening on http://127.0.0.1:' + 8000)
})
const onCloseSignal  = () => {
    server.close(() => {
        process.exit()
    })
    setTimeout(() => process.exit(1), 10000).unref()
}
process.on('SIGINT', onCloseSignal)
process.on('SIGTERM', onCloseSignal)