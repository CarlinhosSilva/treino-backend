import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'

export function authenticate(req, res, next) {
  const authorization = req.get('authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Autenticação necessária.' })
  }

  try {
    const payload = jwt.verify(authorization.slice(7), env.jwtSecret)
    if (typeof payload !== 'object' || !payload.sub || !payload.role) {
      return res.status(401).json({ error: 'Token inválido.' })
    }

    req.user = { id: payload.sub, role: payload.role }
    return next()
  } catch {
    return res.status(401).json({ error: 'Token inválido ou expirado.' })
  }
}

export function requireRole(role) {
  return (req, res, next) => {
    if (req.user?.role !== role) {
      return res.status(403).json({ error: 'Você não tem permissão para esta ação.' })
    }
    return next()
  }
}
