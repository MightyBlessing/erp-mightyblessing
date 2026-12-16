// 기존 북마크의 해시 경로를 현재 앱 경로로 연결한다.
if (location.pathname === '/' && /^#(?:docs|settle|acct|report|roles|conf)(?:\/|$)/.test(location.hash)) {
  const route = location.hash.slice(1).replace(
    /^docs\/(?!new$|mine$|todo$|progress$|approved$|rejected$|all$)([^/?#]+)$/,
    'docs/d/$1',
  )
  history.replaceState(null, '', '/' + route)
}
window.erpClient = (() => {
  const versions = new Map()
  const snapshots = new Map()
  const observers = new Set()
  const authObservers = new Set()
  async function api(path, method = 'GET', body) {
    const response = await fetch('/api/' + path, {
      method,
      credentials: 'same-origin',
      headers:
        body instanceof Blob
          ? { 'Content-Type': body.type || 'application/octet-stream' }
          : { 'Content-Type': 'application/json' },
      body: body instanceof Blob ? body : JSON.stringify(body),
    })
    if (response.status === 503)
      throw new Error('ERP 업데이트 중입니다. 잠시 후 다시 시도해 주세요.')
    if (response.status === 429 && path.startsWith('evidence/'))
      throw new Error('다른 증빙을 업로드 중입니다. 3초 후 다시 시도해 주세요.')
    if (!response.ok)
      throw new Error(
        response.status === 409
          ? '다른 사용자가 수정했습니다. 다시 열어 주세요.'
          : '요청 실패 (' + response.status + ')',
      )
    if (
      (response.headers.get('content-type') || '').includes('application/json')
    )
      return response.json()
    return null
  }
  async function result(fn) {
    try {
      return { data: await fn(), error: null }
    } catch (error) {
      return { data: null, error }
    }
  }
  const key = (col, id) => JSON.stringify([col, id])
  function rows(col, list, notify) {
    const current = new Map(list.map((row) => [row.id, row]))
    const previous = snapshots.get(col)
    for (const row of list) {
      versions.set(key(col, row.id), row.version)
      if (notify && previous?.get(row.id)?.version !== row.version)
        observers.forEach((fn) =>
          fn({ eventType: 'UPDATE', new: { ...row, collection: col } }),
        )
    }
    for (const id of previous?.keys() || [])
      if (!current.has(id)) {
        versions.delete(key(col, id))
        if (notify)
          observers.forEach((fn) =>
            fn({ eventType: 'DELETE', old: { collection: col, id } }),
          )
      }
    snapshots.set(col, current)
    return list
  }
  const changes = new Set()
  let fullRefresh = false
  let active
  async function drain() {
    while (fullRefresh || changes.size) {
      if (fullRefresh) {
        fullRefresh = false
        changes.clear()
        for (const col of snapshots.keys())
          rows(col, await api('docs/' + encodeURIComponent(col)), true)
        continue
      }
      const entry = changes.values().next().value
      changes.delete(entry)
      const [col, id] = JSON.parse(entry)
      const [row] = await api(
        'docs/' + encodeURIComponent(col) + '?id=' + encodeURIComponent(id),
      )
      const snapshot = snapshots.get(col)
      if (row) {
        if (snapshot.get(id)?.version === row.version) continue
        snapshot.set(id, row)
        versions.set(entry, row.version)
        observers.forEach((fn) =>
          fn({ eventType: 'UPDATE', new: { ...row, collection: col } }),
        )
      } else if (snapshot.delete(id)) {
        versions.delete(entry)
        observers.forEach((fn) =>
          fn({ eventType: 'DELETE', old: { collection: col, id } }),
        )
      }
    }
  }
  let retry
  function refresh(event) {
    if (document.hidden || !observers.size) return
    if (event?.type === 'message') {
      const [col, id] = JSON.parse(event.data)
      if (!snapshots.has(col)) return
      changes.add(key(col, id))
    } else fullRefresh = true
    if (!active)
      active = drain()
        .catch(() => {
          clearTimeout(retry)
          retry = setTimeout(refresh, 3000)
        })
        .finally(() => {
          active = undefined
        })
    return active
  }
  let timer
  function from(table) {
    let op = 'GET',
      payload,
      single = false
    const fields = {}
    const query = {
      select() {
        return query
      },
      eq(field, value) {
        fields[field] = value
        return query
      },
      maybeSingle() {
        single = true
        return query
      },
      update(data) {
        op = 'PATCH'
        payload = data
        return query
      },
      upsert(data) {
        op = 'PUT'
        payload = data
        return query
      },
      delete() {
        op = 'DELETE'
        return query
      },
      then(ok, no) {
        return result(async () => {
          if (table === 'docs') {
            const col = payload?.collection ?? fields.collection,
              id = payload?.id ?? fields.id
            const path = 'docs/' + encodeURIComponent(col)
            if (op === 'GET')
              return rows(
                col,
                await api(path),
                observers.size > 0 && snapshots.has(col),
              )
            const response = await api(
              path + '/' + encodeURIComponent(id),
              op,
              {
                data: payload?.data,
                version: payload?.version ?? versions.get(key(col, id)),
              },
            )
            if (response) {
              const current = versions.get(key(col, id))
              if (!current || BigInt(response.version) >= BigInt(current)) {
                versions.set(key(col, id), response.version)
                if (response.data) {
                  const row = { ...response, id, collection: col }
                  snapshots.get(col)?.set(id, row)
                  observers.forEach(fn => fn({ eventType: 'UPDATE', new: row }))
                }
              }
            } else versions.delete(key(col, id))
            return response
          }
          if (op === 'GET') {
            const list = await api(table)
            const filtered = list.filter((row) =>
              Object.keys(fields).every((f) => row[f] === fields[f]),
            )
            return single ? filtered[0] || null : filtered
          }
          return api(table, op, { ...payload, ...fields })
        }).then(ok, no)
      },
    }
    return query
  }
  function emit(event, session) {
    authObservers.forEach((fn) => fn(event, session))
  }
  let linkLogin
  const auth = {
    getSession() {
      return result(async () => {
        const token = new URLSearchParams(location.hash.slice(1)).get(
          'email_token',
        )
        if (token && !linkLogin) {
          history.replaceState(null, '', location.pathname + location.search)
          linkLogin = api('auth/verify', 'POST', { link: token }).then((s) => {
            emit('SIGNED_IN', s)
            return s
          })
        }
        if (linkLogin) {
          try {
            await linkLogin
          } finally {
            linkLogin = null
          }
        }
        return { session: await api('session') }
      })
    },
    onAuthStateChange(fn) {
      authObservers.add(fn)
      return {
        data: { subscription: { unsubscribe: () => authObservers.delete(fn) } },
      }
    },
    signInWithOtp({ email }) {
      return result(() => api('auth/email', 'POST', { email }))
    },
    verifyOtp({ email, token }) {
      return result(async () => {
        const session = await api('auth/verify', 'POST', { email, code: token })
        emit('SIGNED_IN', session)
        return { session }
      })
    },
    signInWithOAuth() {
      location.assign('/api/auth/google')
      return Promise.resolve({ error: null })
    },
    signOut() {
      return result(async () => {
        await api('logout', 'POST', {})
        emit('SIGNED_OUT', null)
        location.replace('/login')
      })
    },
  }
  const storage = {
    from() {
      return {
        upload(path, blob) {
          return result(() =>
            api('evidence/' + encodeURIComponent(path), 'PUT', blob),
          )
        },
        createSignedUrl(path) {
          return result(async () => ({
            signedUrl: (await api('evidence?path=' + encodeURIComponent(path)))
              .url,
          }))
        },
        remove(paths) {
          return result(() =>
            Promise.all(
              paths.map((path) =>
                api('evidence?path=' + encodeURIComponent(path), 'DELETE'),
              ),
            ),
          )
        },
      }
    },
  }
  async function pay(collection, id, options) {
    const value = await api(
      'pay/' + collection + '/' + encodeURIComponent(id),
      'POST',
      options,
    )
    await refresh()
    return value
  }
  async function receipt(id, rid, row) {
    await api(
      'receipts/' + encodeURIComponent(id) + '/' + encodeURIComponent(rid),
      row ? 'PUT' : 'DELETE',
      row,
    )
    await refresh()
  }
  return {
    from,
    version: (col, id) => versions.get(key(col, id)),
    hasSnapshot: (col, id, version) =>
      snapshots.get(col)?.get(id)?.version === version,
    auth,
    storage,
    pay,
    receipt,
    refresh,
    channel() {
      return {
        on(_event, _filter, fn) {
          observers.add(fn)
          return this
        },
        subscribe() {
          if (!timer) {
            timer = new EventSource('/api/changes')
            timer.addEventListener('ready', refresh)
            timer.onmessage = refresh
            document.addEventListener('visibilitychange', refresh)
            window.addEventListener('online', refresh)
          }
          return this
        },
      }
    },
  }
})()
