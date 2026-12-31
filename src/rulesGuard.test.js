import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A guard on the security rules' text. The real tests need the Firebase emulator (npm run test:emulators); this one
 * runs anywhere and fails if a sensitive collection's rule is made broader by accident.
 */
const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

function block(name) {
  const start = rules.indexOf(`match /${name}/{`);
  if (start === -1) throw new Error(`No rule block for ${name}`);
  const wildcardEnd = rules.indexOf('}', start); // the {id} in `match /name/{id} {`
  const open = rules.indexOf('{', wildcardEnd);
  let depth = 0;
  for (let i = open; i < rules.length; i += 1) {
    if (rules[i] === '{') depth += 1;
    if (rules[i] === '}') { depth -= 1; if (depth === 0) return rules.slice(start, i + 1); }
  }
  throw new Error(`Unbalanced block for ${name}`);
}
const allows = (name) => block(name).split('\n').map((line) => line.trim()).filter((line) => line.startsWith('allow'));

describe('firestore.rules stays narrow', () => {
  it('lets a person read only their own account', () => {
    const read = block('users').slice(block('users').indexOf('allow read'));
    expect(read.split(';')[0]).toBe('allow read: if signedIn() && userId == uid()');
    expect(block('users')).not.toMatch(/allow read[^;]*(isAgent|isOwner|isClient|isField)/);
  });

  it('keeps listings and stays out of field workers’ direct reach, and scoped to who may read them', () => {
    ['listings', 'reservations'].forEach((name) => {
      const text = block(name);
      const read = text.slice(text.indexOf('allow read'), text.indexOf(';', text.indexOf('allow read')));
      expect(read).not.toMatch(/isField\(\)/);
      expect(read).not.toMatch(/if signedIn\(\) && \(\s*isAgent\(\) \|\| isSubagent\(\)\s*\|\|/);
    });
    const listingRead = block('listings');
    expect(listingRead).toMatch(/agentId == agentProfileId\(\)/);
    expect(listingRead).toMatch(/published/);
    const stayRead = block('reservations');
    expect(stayRead).toMatch(/get\('agentId', ''\) == agentProfileId\(\)/);
    expect(stayRead).toMatch(/partnerAgentId/);
    expect(stayRead).toMatch(/allow create, update, delete: if false/);
  });

  it('closes collections that only the server or nobody uses', () => {
    ['fieldTasks', 'dayRules', 'maintenanceBlocks'].forEach((name) => {
      expect(allows(name)).toEqual(['allow read, write: if false;']);
    });
  });

  it('keeps notices, notifications, audit history and user settings strictly scoped', () => {
    expect(block('notices')).toMatch(/ownerId == ownerProfileId\(\)/);
    expect(block('notices')).toMatch(/agentId == agentProfileId\(\)/);
    expect(block('notices')).toMatch(/agentId != 'all'/);
    expect(block('notifications')).toMatch(/recipientId == ownProfileId\(\)/);
    expect(block('notifications')).toMatch(/allow create: if false;/);
    expect(block('clientNotifications')).toMatch(/guest == guestProfileId\(\)/);
    expect(block('clientNotifications')).toMatch(/allow create, delete: if false;/);
    expect(block('auditHistory')).toMatch(/allow create: if false;/);
    expect(block('auditHistory')).toMatch(/allow update, delete: if false/);
    expect(block('reviews')).toMatch(/allow create: if false;/);
    expect(block('reviewResponses')).toMatch(/allow create: if false;/);
    expect(block('agentReviews')).toMatch(/allow create: if false;/);
    expect(block('userSettings')).toMatch(/allow read, write: if verified\(\) && userId == uid\(\)/);
    expect(block('pushTokens')).toMatch(/allow read, delete: if verified\(\) && userId == uid\(\)/);
    expect(rules).toMatch(/function validListingData\(data\)/);
  });

  it('lets clients read but never write records that Cloud Functions own', () => {
    ['agentLinks', 'invites', 'fieldLinks', 'partnerOffers'].forEach((name) => {
      expect(allows(name)).toContain('allow write: if false;');
      expect(allows(name).filter((line) => line.startsWith('allow read'))).toHaveLength(1);
    });
  });

  it('never exposes an email through public profiles', () => {
    const text = block('publicProfiles');
    expect(rules).toMatch(/hasOnly\(\['role', 'profileId', 'name', 'location', 'bio', 'photoURL', 'updatedAt'\]\)/);
    expect(text).not.toMatch(/email/i);
    expect(allows('publicProfiles')).toContain('allow delete: if false;');
  });

  it('has no read rule that is open to everyone signed in, except public profiles', () => {
    const blocks = [...rules.matchAll(/match \/([A-Za-z]+)\/\{/g)].map((match) => match[1]).filter((name) => name !== 'databases');
    expect(blocks.length).toBeGreaterThan(10);
    const open = blocks.filter((name) => /allow read(, [a-z]+)*: if signedIn\(\);/.test(block(name)));
    expect(open).toEqual(['publicProfiles']);
  });

  it('keeps sub-agents to the owner who made them', () => {
    const text = block('subagents');
    expect(text).toMatch(/allow read, delete: if verified\(\) && isOwner\(\) && resource.data.linkedOwnerId == ownerProfileId\(\)/);
    expect(text).not.toMatch(/isSubagent\(\)/);
  });
});
