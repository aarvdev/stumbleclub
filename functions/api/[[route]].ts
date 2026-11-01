import { handleApi } from '../../server/api';
import type { Env } from '../../server/lib';

export const onRequest: PagesFunction<Env> = ({ request, env, waitUntil }) => handleApi(request, env, waitUntil);
