import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { WorkflowMetricsController } from './workflow-metrics.controller';
import { WorkflowMetricsService } from './workflow-metrics.service';

@Module({
  imports: [PrismaModule],
  controllers: [WorkflowMetricsController],
  providers: [WorkflowMetricsService],
})
export class WorkflowMetricsModule {}
