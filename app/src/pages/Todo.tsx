import { Link } from 'react-router-dom'
import { paths } from '../routes/paths'

/* 아직 안 옮긴 화면. 옛 ERP 에서 쓰던 화면을 그대로 쓸 수 있도록
   링크를 걸어둔다. 한 화면씩 옮기는 동안 둘 다 돌아간다. */
export function Todo({ title, from }: { title: string; from: string }) {
  return (
    <div className="card">
      <div className="empty">
        <strong>{title} — 옮기는 중</strong>
        이 화면은 아직 새 ERP로 안 넘어왔습니다. 그동안은 기존 ERP에서
        쓰시면 됩니다. 자료는 같은 곳을 보고 있어서 어느 쪽에서 고쳐도
        똑같이 반영됩니다.
        <div style={{ marginTop: 12, display: 'flex', gap: 8, justifyContent: 'center' }}>
          <a className="btn primary" href={`https://erp-mightyblessing.vercel.app/#${from}`}>
            기존 ERP에서 열기
          </a>
          <Link className="btn" to={paths.dash()}>
            대시보드로
          </Link>
        </div>
      </div>
    </div>
  )
}
