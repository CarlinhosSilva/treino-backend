import { Router } from 'express'
import { pool } from '../db.js'
import { asyncHandler } from '../middleware/asyncHandler.js'
import { authenticate, requireRole } from '../middleware/authenticate.js'
import { addCurrentVideoAvailability } from '../services/planQueries.js'
import { emitUserEvent } from '../services/realtimeServer.js'

const router = Router()

async function findAuthorizedExercise(req) {
  const result = await pool.query(
    `SELECT pa.id, pa.student_id AS "studentId", pa.teacher_id AS "teacherId"
     FROM plan_assignments pa
     JOIN plan_days pd ON pd.plan_id = pa.plan_id
     JOIN exercises e ON e.plan_day_id = pd.id
     WHERE pa.id = $1 AND e.id = $2
       AND (
         (pa.student_id = $3 AND $4 = 'student'
          AND EXISTS (
            SELECT 1 FROM teacher_students ts
            WHERE ts.teacher_id = pa.teacher_id
              AND ts.student_id = pa.student_id
              AND ts.is_active = TRUE
          ))
         OR (pa.teacher_id = $3 AND $4 = 'teacher')
       )`,
    [req.params.assignmentId, req.params.exerciseId, req.user.id, req.user.role],
  )
  return result.rows[0]
}

router.get('/', authenticate, requireRole('teacher'), asyncHandler(async (req, res) => {
  const result = await pool.query(
    `SELECT pa.id, pa.plan_id AS "planId", pa.student_id AS "studentId",
            pa.plan_snapshot AS snapshot, pa.assigned_at AS "assignedAt",
            u.name AS "studentName"
     FROM plan_assignments pa
     JOIN users u ON u.id = pa.student_id
     WHERE pa.teacher_id = $1
     ORDER BY pa.assigned_at DESC`,
    [req.user.id],
  )
  const assignments = result.rows.map(({ snapshot, ...assignment }) => ({
    ...snapshot,
    ...assignment,
  }))
  return res.json({
    assignments: await addCurrentVideoAvailability(pool, assignments),
  })
}))

router.get('/unread', authenticate, asyncHandler(async (req, res) => {
  const result = await pool.query(
    `SELECT m.id, m.message, m.created_at AS "createdAt",
            pa.id AS "assignmentId", e.id AS "exerciseId",
            e.name AS "exerciseName",
            pa.plan_snapshot ->> 'title' AS "planTitle",
            u.name AS "senderName",
            COUNT(*) OVER() AS "unreadCount"
     FROM discussion_messages m
     JOIN exercise_discussions d ON d.id = m.discussion_id
     JOIN plan_assignments pa ON pa.id = d.assignment_id
     JOIN exercises e ON e.id = d.exercise_id
     JOIN users u ON u.id = m.sender_id
     WHERE m.read_at IS NULL
       AND m.sender_id <> $1
       AND (
         (pa.student_id = $1 AND $2 = 'student'
          AND EXISTS (
            SELECT 1 FROM teacher_students ts
            WHERE ts.teacher_id = pa.teacher_id
              AND ts.student_id = pa.student_id
              AND ts.is_active = TRUE
          ))
         OR (pa.teacher_id = $1 AND $2 = 'teacher')
       )
     ORDER BY m.created_at DESC
     LIMIT 30`,
    [req.user.id, req.user.role],
  )
  const messages = result.rows.map(({ unreadCount, ...message }) => message)
  return res.json({
    unreadCount: Number(result.rows[0]?.unreadCount || 0),
    messages,
  })
}))

router.get(
  '/:assignmentId/exercises/:exerciseId/messages',
  authenticate,
  asyncHandler(async (req, res) => {
    const access = await findAuthorizedExercise(req)
    if (!access) return res.status(404).json({ error: 'Conversa não encontrada.' })

    await pool.query(
      `UPDATE discussion_messages m
       SET read_at = NOW()
       FROM exercise_discussions d
       WHERE d.assignment_id = $1
         AND d.exercise_id = $2
         AND m.discussion_id = d.id
         AND m.sender_id <> $3
         AND m.read_at IS NULL`,
      [req.params.assignmentId, req.params.exerciseId, req.user.id],
    )
    const result = await pool.query(
      `SELECT m.id, m.message, m.created_at AS "createdAt", m.read_at AS "readAt",
              u.id AS "senderId", u.name AS "senderName", u.role AS "senderRole"
       FROM exercise_discussions d
       JOIN discussion_messages m ON m.discussion_id = d.id
       JOIN users u ON u.id = m.sender_id
       WHERE d.assignment_id = $1 AND d.exercise_id = $2
       ORDER BY m.created_at, m.id`,
      [req.params.assignmentId, req.params.exerciseId],
    )
    return res.json({ messages: result.rows })
  }),
)

router.post(
  '/:assignmentId/exercises/:exerciseId/messages',
  authenticate,
  asyncHandler(async (req, res) => {
    const access = await findAuthorizedExercise(req)
    if (!access) return res.status(404).json({ error: 'Conversa não encontrada.' })

    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : ''
    if (!message || message.length > 2000) {
      return res.status(400).json({ error: 'A mensagem deve ter entre 1 e 2000 caracteres.' })
    }

    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(
        `INSERT INTO exercise_discussions (assignment_id, exercise_id)
         VALUES ($1, $2)
         ON CONFLICT (assignment_id, exercise_id) DO NOTHING`,
        [req.params.assignmentId, req.params.exerciseId],
      )
      const discussionResult = await client.query(
        `SELECT id FROM exercise_discussions
         WHERE assignment_id = $1 AND exercise_id = $2`,
        [req.params.assignmentId, req.params.exerciseId],
      )
      const messageResult = await client.query(
        `INSERT INTO discussion_messages (discussion_id, sender_id, message)
         VALUES ($1, $2, $3)
         RETURNING id, message, created_at AS "createdAt"`,
        [discussionResult.rows[0].id, req.user.id, message],
      )
      const senderResult = await client.query(
        'SELECT id AS "senderId", name AS "senderName", role AS "senderRole" FROM users WHERE id = $1',
        [req.user.id],
      )
      await client.query('COMMIT')
      const recipientId = req.user.role === 'student' ? access.teacherId : access.studentId
      const createdMessage = {
        ...messageResult.rows[0],
        ...senderResult.rows[0],
      }
      emitUserEvent(recipientId, 'new-message', {
        assignmentId: req.params.assignmentId,
        exerciseId: req.params.exerciseId,
        message: createdMessage,
      })
      return res.status(201).json({
        message: createdMessage,
      })
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }),
)

export default router
