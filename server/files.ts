import { randomUUID } from 'node:crypto'
import express from 'express'
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { pool, transaction } from './db.ts'

const s3 = new S3Client({
  region: process.env.AWS_REGION || 'ap-northeast-2',
  endpoint: process.env.S3_ENDPOINT,
  forcePathStyle: !!process.env.S3_ENDPOINT,
})
const Bucket = process.env.EVIDENCE_BUCKET
export async function storeEvidence(Key, Body, ContentType, owner) {
  await s3.send(new PutObjectCommand({ Bucket, Key, Body, ContentType }))
  try {
    await pool.query('insert into evidence values($1,$2,$3,$4)', [
      Key,
      owner,
      Body.length,
      ContentType,
    ])
  } catch (error) {
    await s3.send(new DeleteObjectCommand({ Bucket, Key }))
    throw error
  }
}
export function registerFiles(app) {
  app.put(
    '/api/evidence/:docId',
    express.raw({ type: () => true, limit: 15728640 }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body) || !req.body.length)
        return res.sendStatus(400)
      const Key = encodeURIComponent(req.params.docId) + '/' + randomUUID()
      const ContentType = req.get('Content-Type') || 'application/octet-stream'
      await storeEvidence(Key, req.body, ContentType, req.member.uid)
      res.status(201).json({ path: Key })
    },
  )
  app.get('/api/evidence', async (req, res) => {
    const Key = req.query.path
    if (typeof Key !== 'string') return res.sendStatus(400)
    if (
      !(await pool.query('select 1 from evidence where path=$1', [Key]))
        .rowCount
    )
      return res.sendStatus(404)
    res.json({
      url: await getSignedUrl(
        s3,
        new GetObjectCommand({
          Bucket,
          Key,
          ResponseContentDisposition: 'attachment',
        }),
        { expiresIn: 600 },
      ),
    })
  })
  app.delete('/api/evidence', async (req, res) => {
    const Key = req.query.path
    if (typeof Key !== 'string') return res.sendStatus(400)
    const removed = await transaction(async (db) => {
      const row = await db.query(
        'delete from evidence where path=$1 and owner_uid=$2 returning path',
        [Key, req.member.uid],
      )
      if (!row.rowCount) return false
      await s3.send(new DeleteObjectCommand({ Bucket, Key }))
      return true
    })
    res.sendStatus(removed ? 204 : 403)
  })
}
