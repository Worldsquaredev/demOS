import { communityDelivery } from '../../vendor/core/community-delivery';
import { writeRecord } from '../write';
import { ApiError, me, uuid, view } from './common';

export function delivery() {
  const accountId = me();
  if (!accountId) throw new ApiError('device-locked');
  return communityDelivery({ view: view(), accountId, uuid, write: writeRecord });
}
