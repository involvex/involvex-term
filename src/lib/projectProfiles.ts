export interface ProjectProfileRule {
	/** Absolute or stable path prefix (repo root recommended). */
	path: string
	profileId: string
}

function normalizePathKey(p: string): string {
	const trimmed = p.trim()
	if (!trimmed) return ''
	return trimmed.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

function pathMatches(candidate: string, prefix: string): boolean {
	if (!candidate || !prefix) return false
	if (candidate === prefix) return true
	return candidate.startsWith(`${prefix}/`)
}

/**
 * Pick the profile for a cwd when no explicit profile was chosen.
 * Longest matching rule wins; checks cwd and optional git repo root.
 */
export function resolveProjectProfileId(opts: {
	cwd: string
	repoRoot?: string | null
	rules: ProjectProfileRule[]
	knownProfileIds: readonly string[]
	defaultProfileId: string
}): string {
	const known = new Set(opts.knownProfileIds)
	const fallback = known.has(opts.defaultProfileId)
		? opts.defaultProfileId
		: (opts.knownProfileIds[0] ?? opts.defaultProfileId)

	const candidates = [
		normalizePathKey(opts.cwd),
		opts.repoRoot ? normalizePathKey(opts.repoRoot) : '',
	].filter(Boolean)

	if (candidates.length === 0 || opts.rules.length === 0) return fallback

	let bestLen = -1
	let bestProfile: string | null = null

	for (const rule of opts.rules) {
		const prefix = normalizePathKey(rule.path)
		if (!prefix || !known.has(rule.profileId)) continue
		for (const cand of candidates) {
			if (!pathMatches(cand, prefix)) continue
			if (prefix.length > bestLen) {
				bestLen = prefix.length
				bestProfile = rule.profileId
			}
		}
	}

	return bestProfile ?? fallback
}
