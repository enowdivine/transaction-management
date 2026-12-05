import { Module } from '@nestjs/common';
import { IdempotencyStore } from './idempotency.store.js';
import { TransactionsController } from './transactions.controller.js';
import { TransactionsService } from './transactions.service.js';

@Module({
  controllers: [TransactionsController],
  providers: [TransactionsService, IdempotencyStore],
})
export class TransactionsModule {}
