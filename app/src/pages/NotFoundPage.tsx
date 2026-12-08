import { Link } from 'react-router-dom'
import { paths } from '../routes/paths'

export function NotFoundPage() {
  return (
    <div className="card">
      <div className="empty">
        <strong>없는 주소입니다</strong>
        주소가 바뀌었거나 지워진 화면일 수 있습니다.
        <div style={{ marginTop: 12 }}>
          <Link className="btn" to={paths.dash()}>
            대시보드로
          </Link>
        </div>
      </div>
    </div>
  )
}
