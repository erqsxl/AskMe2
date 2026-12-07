import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openCatalog } from './database.mjs'

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8')
const tenge = new Intl.NumberFormat('ru-KZ')
const escape = value => String(value).replace(/[&<>"']/g, token => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[token])

function render({ products, product, offers, editing, token, saved, message }) {
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>AskMe — каталог SQLite</title>
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <main>
    <header>
      <a class="logo" href="/">Ask<span>Me</span></a>
      <span class="badge">Учебная версия · SQLite</span>
    </header>
    <h1>${editing ? 'Редактор предложений' : 'Цены по филиалам'}</h1>
    <p>Демонстрационные цены и наличие читаются из локальной базы. Это не данные магазинов в реальном времени.</p>
    <nav aria-label="Режим страницы">
      <a href="/?product=${product.id}" ${editing ? '' : 'aria-current="page"'}>Каталог</a>
      <a href="/edit?product=${product.id}" ${editing ? 'aria-current="page"' : ''}>Редактирование</a>
    </nav>
    <form class="picker" action="${editing ? '/edit' : '/'}" method="get">
      <label for="product">Товар</label>
      <div>
        <select id="product" name="product">
          ${products.map(item => `<option value="${item.id}" ${item.id === product.id ? 'selected' : ''}>${escape(item.name)}</option>`).join('')}
        </select>
        <button type="submit">Показать</button>
      </div>
    </form>
    ${saved ? '<p class="notice" role="status">Изменение сохранено в SQLite. Откройте каталог или обновите его в другой вкладке.</p>' : ''}
    ${message ? `<p class="notice" role="alert">${escape(message)}</p>` : ''}
    <section aria-labelledby="offers-title">
      <h2 id="offers-title">${escape(product.name)}</h2>
      ${offers.length ? offers.map(offer => `
        <article>
          <div><h3>${escape(offer.name)}</h3><p>${escape(offer.address)}</p></div>
          ${editing ? `
            <form class="editor" method="post" action="/edit">
              <input type="hidden" name="token" value="${token}">
              <input type="hidden" name="productId" value="${product.id}">
              <input type="hidden" name="branchId" value="${offer.branchId}">
              <label>Цена, ₸ <input type="number" name="price" value="${offer.price}" min="0" max="1000000" step="1" required></label>
              <label>Наличие <select name="inStock"><option value="1" ${offer.inStock ? 'selected' : ''}>В наличии</option><option value="0" ${offer.inStock ? '' : 'selected'}>Нет в наличии</option></select></label>
              <button type="submit" aria-label="Сохранить предложение ${escape(offer.name)}">Сохранить</button>
            </form>` : `
            <div class="summary"><strong>${tenge.format(offer.price)} ₸</strong><span>${offer.inStock ? 'В наличии' : 'Нет в наличии'}</span></div>`}
        </article>`).join('') : '<p>Предложений для этого товара пока нет.</p>'}
    </section>
    <footer>Товар → предложение → филиал. Цены сохраняются в файле <code>askme.db</code>.</footer>
  </main>
</body>
</html>`
}

export function createCatalogHandler(catalog, token = randomUUID()) {
  return async (request, response) => {
    const send = (status, type, body) => {
      response.writeHead(status, {
        'Content-Type': `${type}; charset=utf-8`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'",
      })
      response.end(body)
    }
    try {
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(request.headers.host ?? '')) {
        return send(403, 'text/plain', 'Откройте каталог через localhost.')
      }
      const url = new URL(request.url, 'http://127.0.0.1')
      if (request.method === 'GET' && url.pathname === '/styles.css') return send(200, 'text/css', css)
      if (request.method === 'GET' && url.pathname === '/api/catalog') {
        return send(200, 'application/json', JSON.stringify({
          products: catalog.listProducts().map(product => ({ ...product, offers: catalog.listOffers(product.id) })),
        }))
      }
      if (!['/', '/edit'].includes(url.pathname)) return send(404, 'text/plain', 'Страница не найдена.')
      const products = catalog.listProducts()
      const editing = url.pathname === '/edit'
      const page = (id, status = 200, message = '') => {
        const product = products.find(item => item.id === id) ?? products[0]
        return send(status, 'text/html', render({ products, product, offers: catalog.listOffers(product.id), editing, token, saved: url.searchParams.get('saved') === '1', message }))
      }
      if (request.method === 'GET') return page(Number(url.searchParams.get('product')))
      if (request.method !== 'POST' || !editing) return send(405, 'text/plain', 'Этот метод не поддерживается.')
      if (request.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') {
        return send(415, 'text/plain', 'Формат формы не поддерживается.')
      }
      let body = ''
      for await (const chunk of request) {
        body += chunk.toString()
        if (body.length > 2048) return send(413, 'text/plain', 'Слишком большой запрос.')
      }
      const form = new URLSearchParams(body)
      if (form.get('token') !== token) return send(403, 'text/plain', 'Откройте редактор заново.')
      const productId = Number(form.get('productId'))
      const branchId = Number(form.get('branchId'))
      const price = form.get('price') ?? ''
      const inStock = form.get('inStock')
      if (!Number.isSafeInteger(productId) || productId < 1 || !Number.isSafeInteger(branchId) || branchId < 1 ||
          !/^\d{1,7}$/.test(price) || Number(price) > 1_000_000 || !['0', '1'].includes(inStock)) {
        return page(productId, 400, 'Введите целую цену от 0 до 1 000 000 ₸ и выберите наличие.')
      }
      if (!catalog.saveOffer({ productId, branchId, price: Number(price), inStock: Number(inStock) })) {
        return page(productId, 404, 'Предложение не найдено.')
      }
      response.writeHead(303, { Location: `/edit?product=${productId}&saved=1`, 'Cache-Control': 'no-store' })
      response.end()
    } catch (error) {
      console.error(error)
      send(500, 'text/plain', 'Не удалось обработать запрос к учебному каталогу.')
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const catalog = openCatalog()
  const port = Number(process.env.ASKME_SQLITE_PORT || 3100)
  const server = createServer(createCatalogHandler(catalog))
  server.on('close', () => catalog.close())
  server.listen(port, '127.0.0.1', () => console.log(`AskMe SQLite: http://127.0.0.1:${port}`))
}
