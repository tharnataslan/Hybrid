/* POST /api/garmin/send — envia ao Intervals.icu as corridas confirmadas na prévia. */
import { handleSend } from '../../server/garmin/handler.js';
export const config = { runtime: 'nodejs', maxDuration: 40 };
export const POST = request => handleSend(request);
