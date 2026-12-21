import { Injectable } from '@nestjs/common';

export interface HealthStatus {
  status: 'ok';
  service: 'fluxo-claro-api';
}

@Injectable()
export class HealthService {
  check(): HealthStatus {
    return { status: 'ok', service: 'fluxo-claro-api' };
  }
}
