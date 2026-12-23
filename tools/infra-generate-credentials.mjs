#!/usr/bin/env node
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import {
  credentialsPath,
  ensurePrivateDirectory,
  printFatal,
  readJson,
  writePrivateFile,
} from './infra-common.mjs'

import { readSeedIdentities } from './seed-identities.mjs'

const PEOPLE = readSeedIdentities()

function generatePassword() {
  return `${randomBytes(18).toString('base64url')}!${randomBytes(8).toString('hex')}`
}

function validateCredentials(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.users)) return false
  const expected = new Map(PEOPLE.map((person) => [person.email, person]))
  const passwords = new Set()
  for (const user of value.users) {
    const person = expected.get(user.email)
    if (
      !person
      || user.display_name !== person.display_name
      || user.role !== person.role
      || typeof user.password !== 'string'
      || user.password.length < 32
    ) {
      return false
    }
    expected.delete(user.email)
    passwords.add(user.password)
  }
  return expected.size === 0 && passwords.size === PEOPLE.length
}

try {
  ensurePrivateDirectory()
  if (existsSync(credentialsPath)) {
    if (process.argv.includes('--rotate')) {
      throw new Error(
        `Refusing to rotate existing account passwords automatically. Remove ${credentialsPath} deliberately, then run this script again before seeding.`,
      )
    }
    if (!validateCredentials(readJson(credentialsPath, 'household credentials'))) {
      throw new Error(`${credentialsPath} exists but does not match the expected two-user format.`)
    }
    console.log(`Credentials already exist at ${credentialsPath}; no passwords changed or displayed.`)
  } else {
    const credentials = {
      version: 1,
      generated_at: new Date().toISOString(),
      users: PEOPLE.map((person) => ({ ...person, password: generatePassword() })),
    }
    if (!validateCredentials(credentials)) throw new Error('Generated credentials failed validation.')
    writePrivateFile(credentialsPath, `${JSON.stringify(credentials, null, 2)}\n`)
    console.log(`Generated two unique account passwords in ${credentialsPath} (mode 600).`)
    console.log('Passwords were not displayed.')
  }
} catch (error) {
  printFatal(error)
}
