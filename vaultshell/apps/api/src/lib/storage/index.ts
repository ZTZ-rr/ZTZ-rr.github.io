import type { Config } from '../../config'
import { LocalStorage } from './local'
import { S3Storage } from './s3'
import type { StorageDriver } from './types'

export type { StorageDriver } from './types'

export function createStorage(config: Config): StorageDriver {
  if (config.STORAGE_DRIVER === 's3') {
    return new S3Storage({
      endpoint: config.S3_ENDPOINT,
      region: config.S3_REGION,
      bucket: config.S3_BUCKET,
      accessKeyId: config.S3_ACCESS_KEY,
      secretAccessKey: config.S3_SECRET_KEY,
      forcePathStyle: config.S3_FORCE_PATH_STYLE === 'true',
    })
  }
  return new LocalStorage(config.LOCAL_STORAGE_DIR)
}
