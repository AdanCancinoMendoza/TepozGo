import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { SupabaseStorageService } from './supabase-storage.service';

@Global()
@Module({
  providers: [PrismaService, SupabaseStorageService],
  exports: [PrismaService, SupabaseStorageService],
})
export class DatabaseModule {}
