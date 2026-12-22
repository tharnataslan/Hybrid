/* POST /api/garmin/runs — lê do Intervals.icu as corridas feitas em um período (somente leitura). */
import { handleRuns } from '../../server/garmin/runs.js';
import { defaults } from '../../server/garmin/handler.js';
export const config = { runtime: 'nodejs', maxDuration: 35 };
export const POST = request => handleRuns(request, defaults());
