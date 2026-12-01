import jwt from 'jsonwebtoken'
import { Server } from 'socket.io'
import { env } from '../config/env.js'

let io

export function attachRealtimeServer(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: env.frontendUrl },
  })

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token
    if (typeof token !== 'string') {
      return next(new Error('Autenticação necessária.'))
    }

    try {
      const payload = jwt.verify(token, env.jwtSecret)
      if (
        typeof payload !== 'object'
        || !payload.sub
        || !['teacher', 'student'].includes(payload.role)
      ) {
        return next(new Error('Token inválido.'))
      }

      socket.data.user = { id: payload.sub, role: payload.role }
      socket.data.expiresAt = payload.exp
      return next()
    } catch {
      return next(new Error('Token inválido ou expirado.'))
    }
  })

  io.on('connection', (socket) => {
    socket.join(`user:${socket.data.user.id}`)
    const remaining = socket.data.expiresAt * 1000 - Date.now()
    const expirationTimer = setTimeout(() => socket.disconnect(true), Math.max(remaining, 0))
    expirationTimer.unref()
    socket.on('disconnect', () => clearTimeout(expirationTimer))
  })

  return io
}

export function emitUserEvent(userId, event, payload) {
  if (!io) throw new Error('Servidor de eventos em tempo real não foi inicializado.')
  io.to(`user:${userId}`).emit(event, payload)
}

export function emitDashboardUpdated(userId) {
  if (!io) throw new Error('Servidor de eventos em tempo real não foi inicializado.')
  io.to(`user:${userId}`).emit('dashboard-updated')
}
