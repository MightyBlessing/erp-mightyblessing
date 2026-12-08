import { useParams } from 'react-router-dom'
import { Todo } from './Todo'

export function DocPage({ edit = false }: { edit?: boolean }) {
  const { id } = useParams<{ id: string }>()
  // 주소에 문서 id 가 들어 있다. 이제 이 주소를 그대로 보내면 된다.
  return <Todo title={edit ? '문서 수정' : '문서'} from={`docs/${id ?? ''}`} />
}
