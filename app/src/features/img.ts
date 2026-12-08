/* ─── 올린 그림을 쓸 수 있는 모양으로 줄인다 ───
   옛 erp.html 에서 그대로 옮겼다. 숫자를 바꾸면 이미 등록된 직인과
   새로 올린 직인이 공문에서 다른 크기로 찍힌다.

   원본을 그대로 담으면 문서 한 건이 수 MB가 되어 동기화가 느려진다.
   세 가지가 각각 다른 이유로 다르게 줄인다:
     직인  배경을 빼고 인장만 잘라 정사각 PNG
     로고  배경을 빼되 가로로 긴 모양을 지킨다
     얼굴  배경을 빼면 안 된다 (살구색·흰옷이 뚫린다) */

/** 흰 배경을 빼고, 남은 부분만 잘라 N×N PNG 로 만든다.
 *  스캔한 직인은 대개 흰 종이 위에 찍혀 있어서, 그대로 쓰면 공문 글자를 가린다.
 *  빼낼 게 하나도 없으면(=전부 흰 종이) null 을 준다. */
export function trimImage(img: HTMLImageElement, N: number): string | null {
  const W = img.width
  const H = img.height
  const c0 = document.createElement('canvas')
  c0.width = W
  c0.height = H
  const x0 = c0.getContext('2d')
  if (!x0) return null
  x0.drawImage(img, 0, 0)
  const im = x0.getImageData(0, 0, W, H)
  const px = im.data
  let minX = W
  let minY = H
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4
      const r = px[i]
      const g = px[i + 1]
      const b = px[i + 2]
      const a = px[i + 3]
      if (a < 8) continue
      const mx = Math.max(r, g, b)
      const mn = Math.min(r, g, b)
      /* 밝고 색이 없는 화소 = 종이. 투명하게 만든다. */
      if (mn > 205 && mx - mn < 26) {
        px[i + 3] = 0
        continue
      }
      /* 옅은 회색 테두리는 부드럽게 깎아 계단을 줄인다 */
      if (mn > 170 && mx - mn < 26) {
        px[i + 3] = Math.round((a * (205 - mn)) / 35)
        if (px[i + 3] < 8) continue
      }
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (maxX < 0) return null
  x0.putImageData(im, 0, 0)
  const pad = Math.round(Math.max(maxX - minX, maxY - minY) * 0.04)
  minX = Math.max(0, minX - pad)
  minY = Math.max(0, minY - pad)
  maxX = Math.min(W - 1, maxX + pad)
  maxY = Math.min(H - 1, maxY + pad)
  const cw = maxX - minX + 1
  const ch = maxY - minY + 1
  const cv = document.createElement('canvas')
  cv.width = N
  cv.height = N
  const ctx = cv.getContext('2d')
  if (!ctx) return null
  ctx.imageSmoothingQuality = 'high'
  const r2 = Math.min(N / cw, N / ch)
  const dw = cw * r2
  const dh = ch * r2
  ctx.drawImage(c0, minX, minY, cw, ch, (N - dw) / 2, (N - dh) / 2, dw, dh)
  return cv.toDataURL('image/png')
}

/** 로고는 가로로 긴 그림이라 정사각으로 자르면 안 된다.
 *  흰 배경만 빼고 긴 변을 맞춘다. */
export function trimWide(img: HTMLImageElement, MW: number, MH: number): string | null {
  return trimImage(img, Math.max(MW, MH))
}

/** 얼굴 사진은 배경을 빼면 안 된다. 가운데를 정사각으로 자르고 줄이기만 한다. */
export function fitSquare(img: HTMLImageElement, N: number): string {
  const cv = document.createElement('canvas')
  cv.width = N
  cv.height = N
  const ctx = cv.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  const side = Math.min(img.width, img.height)
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, N, N)
  return cv.toDataURL('image/jpeg', 0.86)
}

/** 파일을 읽어 <img> 로 만들어 준다. 실패하면 사람이 읽을 말로 거절한다. */
export function readImage(file: File, limitMB: number): Promise<HTMLImageElement> {
  return new Promise((ok, no) => {
    if (file.size > limitMB * 1024 * 1024) {
      no(new Error('그림이 너무 큽니다 (' + limitMB + 'MB 이하)'))
      return
    }
    const fr = new FileReader()
    fr.onerror = () => no(new Error('파일을 읽지 못했습니다'))
    fr.onload = () => {
      const img = new Image()
      img.onerror = () =>
        no(new Error('그림 형식을 읽지 못했습니다. PNG 또는 JPG로 올려주세요.'))
      img.onload = () => ok(img)
      img.src = String(fr.result)
    }
    fr.readAsDataURL(file)
  })
}

/** 긴 변이 max 가 되게 줄인다. 투명 PNG 가 검게 나오지 않게
 *  흰 바탕을 먼저 깔고 그린다. */
export function scaleTo(img: HTMLImageElement, max: number): HTMLCanvasElement {
  const r = Math.min(1, max / Math.max(img.width, img.height))
  const cv = document.createElement('canvas')
  cv.width = Math.max(1, Math.round(img.width * r))
  cv.height = Math.max(1, Math.round(img.height * r))
  const cx = cv.getContext('2d')!
  cx.imageSmoothingQuality = 'high'
  cx.fillStyle = '#fff'
  cx.fillRect(0, 0, cv.width, cv.height)
  cx.drawImage(img, 0, 0, cv.width, cv.height)
  return cv
}

export function cvBlob(cv: HTMLCanvasElement, q: number): Promise<Blob> {
  return new Promise((ok, no) => {
    cv.toBlob(
      (b) => (b ? ok(b) : no(new Error('그림을 변환하지 못했습니다'))),
      'image/jpeg',
      q,
    )
  })
}
