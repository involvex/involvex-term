import {describe, expect, it} from 'bun:test'
import {resolveProjectProfileId} from '../../src/lib/projectProfiles.ts'

const known = ['pwsh', 'wsl', 'cmd'] as const

describe('resolveProjectProfileId', () => {
	it('returns default when no rules match', () => {
		expect(
			resolveProjectProfileId({
				cwd: '/home/user/other',
				rules: [{path: '/home/user/proj', profileId: 'wsl'}],
				knownProfileIds: known,
				defaultProfileId: 'pwsh',
			}),
		).toBe('pwsh')
	})

	it('longest prefix wins', () => {
		expect(
			resolveProjectProfileId({
				cwd: '/home/user/proj/app',
				rules: [
					{path: '/home/user', profileId: 'cmd'},
					{path: '/home/user/proj', profileId: 'wsl'},
				],
				knownProfileIds: known,
				defaultProfileId: 'pwsh',
			}),
		).toBe('wsl')
	})

	it('matches repo root when cwd is nested', () => {
		expect(
			resolveProjectProfileId({
				cwd: '/home/user/proj/src/deep',
				repoRoot: '/home/user/proj',
				rules: [{path: '/home/user/proj', profileId: 'wsl'}],
				knownProfileIds: known,
				defaultProfileId: 'pwsh',
			}),
		).toBe('wsl')
	})

	it('ignores rules with unknown profile ids', () => {
		expect(
			resolveProjectProfileId({
				cwd: '/home/user/proj',
				rules: [{path: '/home/user/proj', profileId: 'missing'}],
				knownProfileIds: known,
				defaultProfileId: 'pwsh',
			}),
		).toBe('pwsh')
	})

	it('normalizes Windows-style paths', () => {
		expect(
			resolveProjectProfileId({
				cwd: 'D:\\work\\app\\src',
				repoRoot: 'D:\\work\\app',
				rules: [{path: 'D:/work/app', profileId: 'wsl'}],
				knownProfileIds: known,
				defaultProfileId: 'pwsh',
			}),
		).toBe('wsl')
	})
})
