import { describe, it, expect } from 'vitest'
import { staleChunk } from './pdf'

/* 배포하면 vite 가 파일 이름의 해시를 바꾸고 옛 파일을 지운다.
   배포 전에 열어 둔 탭은 사라진 이름을 부르러 가서 실패한다.
   이걸 「PDF를 못 만들었습니다」로 보여주면 사람은 문서가 잘못된 줄
   알고 계속 다시 누른다. 새로고침하라고 말해 줘야 한다. */
describe('배포로 낡아진 화면 알아보기', () => {
  it('크롬 문구를 잡는다', () => {
    expect(
      staleChunk(
        'Failed to fetch dynamically imported module: ' +
          'https://example.com/assets/html2canvas-Da3O-AEc.js',
      ),
    ).toBe(true)
  })

  it('사파리 문구를 잡는다', () => {
    expect(staleChunk('Importing a module script failed.')).toBe(true)
  })

  it('파이어폭스 문구를 잡는다', () => {
    expect(
      staleChunk('error loading dynamically imported module: /assets/jspdf.js'),
    ).toBe(true)
  })

  it('진짜 PDF 오류는 안 잡는다', () => {
    expect(staleChunk('문서를 찾지 못했습니다')).toBe(false)
    expect(staleChunk('Canvas is empty')).toBe(false)
  })
})
