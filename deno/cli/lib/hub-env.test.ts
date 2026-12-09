import { assertEquals } from '@std/assert'
import { toHubEnvFromServerUrl } from '@/lib/hub-env.ts'

Deno.test('toHubEnvFromServerUrl - the API and an account subdomain of an environment', () => {
  assertEquals(
    toHubEnvFromServerUrl(
      new URL('https://api.skmtc.dev/v1/stacks/a/s/servers/1.0'),
    ),
    'production',
  )
  assertEquals(
    toHubEnvFromServerUrl(new URL('https://ada.skmtc.app/react-stack')),
    'production',
  )
  // A user's handle is their GitHub login, up to 39 characters.
  assertEquals(
    toHubEnvFromServerUrl(new URL(`https://${'a'.repeat(39)}.skmtc.app/react-stack`)),
    'production',
  )
  assertEquals(
    toHubEnvFromServerUrl(
      new URL('https://api.skmtc.co.uk/v1/stacks/a/s/servers/1.0'),
    ),
    'local',
  )
})

Deno.test('toHubEnvFromServerUrl - no environment for any other origin', () => {
  for (
    const url of [
      // No account label, a deeper one, or a host that only ends with the domain.
      'https://skmtc.app/react-stack',
      'https://www.ada.skmtc.app/react-stack',
      'https://ada.skmtc.app.evil.test/react-stack',
      'https://evilskmtc.app/react-stack',
      'https://ada_x.skmtc.app/react-stack',
      // Longer than one DNS label can be.
      `https://${'a'.repeat(64)}.skmtc.app/react-stack`,
      // The retired host, another scheme, a port, a user name.
      'https://stacks.skmtc.dev/a/s',
      'http://ada.skmtc.app/react-stack',
      'https://ada.skmtc.app:8443/react-stack',
      'https://ada@ada.skmtc.app/react-stack',
      'https://ada:pw@api.skmtc.dev/v1/stacks/a/s/servers/1.0',
      // Staging and local have no stack server domain.
      'https://ada.skmtc.net/react-stack',
      'https://ada.skmtc.co.uk/react-stack',
    ]
  ) {
    assertEquals(toHubEnvFromServerUrl(new URL(url)), undefined, url)
  }
})
