import { handleAuth } from '../../_lib/auth-handler.js'

export const config = { api: { bodyParser: false } }
export default handleAuth
