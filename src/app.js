import cors from 'cors'
import express from 'express'
import { env } from './config/env.js'
import { errorHandler } from './middleware/errorHandler.js'
import authRoutes from './routes/auth.routes.js'
import assignmentRoutes from './routes/assignments.routes.js'
import exerciseRoutes from './routes/exercises.routes.js'
import planRoutes from './routes/plans.routes.js'
import relationshipRoutes from './routes/relationship.routes.js'

export const app = express()

app.use(cors({ origin: env.frontendUrl }))
app.use(express.json({ limit: '1mb' }))

app.get('/api/health', (req, res) => res.json({ status: 'ok' }))
app.use('/api/auth', authRoutes)
app.use('/api/assignments', assignmentRoutes)
app.use('/api/exercises', exerciseRoutes)
app.use('/api/relationships', relationshipRoutes)
app.use('/api/plans', planRoutes)
app.use(errorHandler)
