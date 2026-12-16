interface Stamp {
  round?: string
  kind: string
  at?: string
}

// 호출자가 행사별로 묶은 기록을 전달한다. 이관 자료는 마지막 상신 이전만 제외한다.
export function roundRecords<T extends Stamp>(round: string | undefined, rows: T[]): T[] {
  if (round) return rows.filter(row => row.round === round)
  let since = ''
  for (const row of rows) {
    if (row.kind === 'submit' && row.at && row.at > since) since = row.at
  }
  return since ? rows.filter(row => (row.at ?? '') >= since) : rows
}
