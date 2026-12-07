import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { databasePath, openCatalog } from './database.mjs'
import { createCatalogHandler } from './server.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const require = createRequire(import.meta.url)
const host = '127.0.0.1'

async function start() {
  let next
  try {
    next = require.resolve('next/dist/bin/next')
  } catch {
    throw new Error('Next.js не найден. Сначала установите зависимости: npx.cmd --yes pnpm@10 install')
  }

  if (process.argv.includes('--check')) {
    const catalog = openCatalog(':memory:')
    try {
      console.log(`Next.js найден; SQLite доступна (${catalog.listProducts().length} учебных товара).`)
    } finally {
      catalog.close()
    }
    return
  }

  const catalog = openCatalog()
  const server = createServer(createCatalogHandler(catalog))
  server.once('close', () => catalog.close())
  try {
    await new Promise((resolve, reject) => {
      const onError = error => reject(error)
      server.once('error', onError)
      server.listen(3100, host, () => {
        server.off('error', onError)
        resolve()
      })
    })
  } catch (error) {
    catalog.close()
    if (error.code === 'EADDRINUSE') {
      throw new Error('Порт 3100 занят. Остановите старый сервер SQLite (Ctrl+C) и запустите эту команду снова.')
    }
    throw error
  }

  console.log(`Редактор SQLite: http://${host}:3100/edit`)
  console.log(`AskMe: http://${host}:3000 (откройте после сообщения Ready)`)
  const app = spawn(process.execPath, [next, 'dev', '--port', '3000', '--hostname', host], {
    cwd: root,
    env: { ...process.env, ASKME_USE_LOCAL_SQLITE: '1', ASKME_LOCAL_DB_PATH: databasePath, NODE_ENV: 'development' },
    stdio: 'inherit',
  })

  let stopping = false
  function stop() {
    if (stopping) return
    stopping = true
    app.kill()
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  app.once('close', (code, signal) => {
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
    process.exitCode = stopping || signal === 'SIGINT' ? 0 : (code ?? 1)
    server.close()
  })
  app.once('error', error => console.error('Не удалось запустить AskMe:', error.message))
}

start().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
