import type { CliApi } from '@/cli/lib/request.ts'

export const api = {
  'baseUrl': 'https://api.example.com/client/v4',
  'envPrefix': 'FIXTURE_API',
  'auth': {
    'bearerAuth': {
      'type': 'bearer',
      'env': 'FIXTURE_API_TOKEN',
    },
  },
} satisfies CliApi
