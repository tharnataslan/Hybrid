/* POST /api/garmin/status — situação da integração para o proprietário autenticado. */
import { handleStatus } from '../../server/garmin/handler.js';
export const config = { runtime: 'nodejs', maxDuration: 15 };
export const POST = request => handleStatus(request);
