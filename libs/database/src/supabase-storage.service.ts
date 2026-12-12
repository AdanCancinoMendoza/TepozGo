import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

export type StorageBucketKey = 'driver-avatars' | 'taxi-photos' | 'driver-documents';

@Injectable()
export class SupabaseStorageService {
  private readonly logger = new Logger(SupabaseStorageService.name);
  private readonly client: SupabaseClient | null;

  constructor(private readonly config: ConfigService) {
    const url =
      this.config.get<string>('SUPABASE_URL') ||
      this.config.get<string>('NEXT_PUBLIC_SUPABASE_URL');
    const serviceRoleKey = this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    const publishableKey =
      this.config.get<string>('SUPABASE_PUBLISHABLE_KEY') ||
      this.config.get<string>('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
    const key = serviceRoleKey || publishableKey;

    if (url && key) {
      this.client = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      if (!serviceRoleKey) {
        this.logger.warn(
          'Usando SUPABASE_PUBLISHABLE_KEY; configura SUPABASE_SERVICE_ROLE_KEY (secret key) para subir/leer buckets privados (driver-documents).',
        );
      }
    } else {
      this.client = null;
      this.logger.warn(
        'SUPABASE_URL o clave de Supabase no definidas; Supabase Storage deshabilitado.',
      );
    }
  }

  getClient(): SupabaseClient | null {
    return this.client;
  }

  isConfigured(): boolean {
    return this.client !== null;
  }

  async createSignedUploadUrl(bucket: StorageBucketKey, objectPath: string) {
    if (!this.client) {
      throw new Error('Supabase Storage no está configurado.');
    }
    const { data, error } = await this.client.storage
      .from(bucket)
      .createSignedUploadUrl(objectPath);

    if (error) {
      throw new Error(`Error generando signed upload URL en ${bucket}: ${error.message}`);
    }
    return data;
  }

  async uploadBuffer(
    bucket: Exclude<StorageBucketKey, 'driver-documents'>,
    objectPath: string,
    buffer: Buffer,
    contentType = 'image/jpeg',
    upsert = true,
  ): Promise<string> {
    if (!this.client) {
      throw new Error('Supabase Storage no está configurado.');
    }
    const { error } = await this.client.storage.from(bucket).upload(objectPath, buffer, {
      contentType,
      upsert,
      cacheControl: '3600',
    });
    if (error) {
      throw new Error(`Error subiendo archivo a ${bucket}/${objectPath}: ${error.message}`);
    }
    return this.getPublicUrl(bucket, objectPath);
  }

  async deleteObject(bucket: StorageBucketKey, objectPath: string): Promise<boolean> {
    if (!this.client || !objectPath) {
      return false;
    }
    const { error } = await this.client.storage.from(bucket).remove([objectPath]);
    if (error) {
      this.logger.warn(`No se pudo eliminar ${bucket}/${objectPath} de Supabase Storage: ${error.message}`);
      return false;
    }
    this.logger.log(`Archivo anterior eliminado de Supabase Storage: ${bucket}/${objectPath}`);
    return true;
  }

  /**
   * Extrae bucket y ruta de una URL de Supabase Storage (pública o firmada)
   * y elimina el objeto anterior para evitar acumulación de archivos huérfanos.
   */
  async deleteByUrl(url: string | null | undefined): Promise<boolean> {
    if (!this.client || !url || !url.startsWith('http')) {
      return false;
    }
    const match = url.match(/\/storage\/v1\/object\/(?:public|sign)\/([^/]+)\/([^?]+)/i);
    if (!match) {
      return false;
    }
    const bucket = match[1] as StorageBucketKey;
    const allowedBuckets: StorageBucketKey[] = [
      'driver-avatars',
      'taxi-photos',
      'driver-documents',
    ];
    if (!allowedBuckets.includes(bucket)) {
      return false;
    }
    const objectPath = decodeURIComponent(match[2]);
    return this.deleteObject(bucket, objectPath);
  }

  getPublicUrl(bucket: Exclude<StorageBucketKey, 'driver-documents'>, objectPath: string): string {
    if (!this.client) {
      throw new Error('Supabase Storage no está configurado.');
    }
    const { data } = this.client.storage.from(bucket).getPublicUrl(objectPath);
    return data.publicUrl;
  }

  async createSignedDownloadUrl(
    bucket: StorageBucketKey,
    objectPath: string,
    expiresInSeconds = 3600,
  ): Promise<string> {
    if (!this.client) {
      throw new Error('Supabase Storage no está configurado.');
    }
    const { data, error } = await this.client.storage
      .from(bucket)
      .createSignedUrl(objectPath, expiresInSeconds);

    if (error) {
      throw new Error(`Error generando URL firmada en ${bucket}: ${error.message}`);
    }
    return data.signedUrl;
  }
}
