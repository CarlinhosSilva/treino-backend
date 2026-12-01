import { Router } from 'express'
import { pool } from '../db.js'
import { asyncHandler } from '../middleware/asyncHandler.js'
import { authenticate, requireRole } from '../middleware/authenticate.js'
import { emitDashboardUpdated } from '../services/realtimeServer.js'

const router = Router()

router.get('/me', authenticate, asyncHandler(async (req, res) => {
  if (req.user.role === 'teacher') {
    const result = await pool.query(
      `SELECT u.id, u.name, u.email, u.age, u.weight, u.height,
              ts.is_active AS "isActive"
       FROM teacher_students ts
       JOIN users u ON u.id = ts.student_id
       WHERE ts.teacher_id = $1
       ORDER BY u.name`,
      [req.user.id],
    )
    return res.json({ teacher: null, students: result.rows })
  }

  const result = await pool.query(
    `SELECT u.id, u.name, u.email, ts.is_active AS "isActive"
     FROM teacher_students ts
     JOIN users u ON u.id = ts.teacher_id
     WHERE ts.student_id = $1`,
    [req.user.id],
  )
  return res.json({ teacher: result.rows[0] || null, students: [] })
}))

router.patch(
  '/:studentId/status',
  authenticate,
  requireRole('teacher'),
  asyncHandler(async (req, res) => {
    const { isActive } = req.body ?? {}
    if (typeof isActive !== 'boolean') {
      return res.status(400).json({ error: 'Informe se o aluno deve estar ativo.' })
    }

    const result = await pool.query(
      `UPDATE teacher_students
       SET is_active = $1
       WHERE teacher_id = $2 AND student_id = $3
       RETURNING is_active AS "isActive"`,
      [isActive, req.user.id, req.params.studentId],
    )
    if (!result.rowCount) {
      return res.status(404).json({ error: 'Aluno não vinculado a este professor.' })
    }

    emitDashboardUpdated(req.user.id)
    emitDashboardUpdated(req.params.studentId)
    return res.json({ isActive: result.rows[0].isActive })
  }),
)

router.post('/claim', authenticate, requireRole('student'), asyncHandler(async (req, res) => {
  const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : ''
  if (!code) return res.status(400).json({ error: 'Informe o código do professor.' })

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const teacherResult = await client.query(
      `SELECT id, name, email FROM users
       WHERE invite_code = $1 AND role = 'teacher'`,
      [code],
    )
    const teacher = teacherResult.rows[0]
    if (!teacher) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Código de professor não encontrado.' })
    }

    const linkResult = await client.query(
      `INSERT INTO teacher_students (teacher_id, student_id)
       VALUES ($1, $2)
       ON CONFLICT (student_id) DO NOTHING
       RETURNING id`,
      [teacher.id, req.user.id],
    )
    if (!linkResult.rowCount) {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'Este aluno já está vinculado a um professor.' })
    }

    await client.query('COMMIT')
    emitDashboardUpdated(teacher.id)
    emitDashboardUpdated(req.user.id)
    return res.status(201).json({ teacher })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}))

export default router
