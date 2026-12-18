import { Module } from '@nestjs/common';
import { MaintenanceModule } from '../maintenance/maintenance.module';
import { MessagesController, MyMessagesController } from './messages.controller';
import { MessagesService } from './messages.service';

@Module({ imports: [MaintenanceModule], controllers: [MessagesController, MyMessagesController], providers: [MessagesService] })
export class MessagesModule {}
