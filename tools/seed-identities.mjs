import { join } from 'node:path'
import { assertPrivateFile, localDir, readJson } from './infra-common.mjs'

export function readSeedIdentities() {
  const path = join(localDir, 'seed-identities.json')
  assertPrivateFile(path)
  const people = readJson(path, 'seed identities')
  if (
    !Array.isArray(people)
    || people.length !== 2
    || people.some((person) => (
      typeof person?.email !== 'string' || !person.email.includes('@')
      || typeof person?.display_name !== 'string' || !person.display_name.trim()
    ))
    || people[0].email === people[1].email
    || people[0].role !== 'admin'
    || people[1].role !== 'member'
  ) {
    throw new Error('Seed identities must contain one administrator followed by one distinct member.')
  }
  return people
}
