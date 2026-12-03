import {useEffect, useRef} from 'react'
import {trapFocus} from '../lib/focusTrap'
import type {FileDiffResult, GitChangeKind} from '../types'

interface Props {
	result: FileDiffResult | null
	loading: boolean
	onClose: () => void
	onReveal?: () => void
	onCopyPath?: () => void
}

function kindLabel(kind: GitChangeKind): string {
	switch (kind) {
		case 'staged':
			return 'Staged'
		case 'unstaged':
			return 'Unstaged'
		case 'untracked':
			return 'Untracked'
	}
}

function bodyText(result: FileDiffResult | null, loading: boolean): string {
	if (loading) return 'Loading diff…'
	if (!result) return 'No diff'
	if (result.error) return result.error
	if (result.binary) return 'Binary file — no text preview'
	if (result.empty) return 'No preview'
	return result.text
}

export default function DiffPreviewModal({
	result,
	loading,
	onClose,
	onReveal,
	onCopyPath,
}: Props) {
	const dialogRef = useRef<HTMLDivElement>(null)

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.stopPropagation()
				onClose()
			}
		}
		window.addEventListener('keydown', onKey, true)
		return () => window.removeEventListener('keydown', onKey, true)
	}, [onClose])

	useEffect(() => {
		const el = dialogRef.current
		if (!el) return
		return trapFocus(el)
	}, [])

	const title = result
		? `${kindLabel(result.kind)} · ${result.path}`
		: 'Diff preview'
	const truncated = Boolean(result?.truncated)

	return (
		<div
			className="modal-backdrop"
			onClick={onClose}
		>
			<div
				ref={dialogRef}
				className="modal diff-preview-modal"
				onClick={e => e.stopPropagation()}
				role="dialog"
				aria-modal="true"
				aria-labelledby="diff-preview-title"
			>
				<div className="modal-header">
					<div className="diff-preview-title-block">
						<h2 id="diff-preview-title">Diff preview</h2>
						<span
							className="footer-dim diff-preview-path"
							title={result?.path}
						>
							{title}
						</span>
					</div>
					<button
						type="button"
						className="tab-close about-close"
						onClick={onClose}
						aria-label="Close diff preview"
					>
						×
					</button>
				</div>
				<div className="settings-btn-row diff-preview-actions">
					<button
						type="button"
						className="settings-btn"
						disabled={!onCopyPath || !result}
						onClick={() => onCopyPath?.()}
					>
						Copy path
					</button>
					<button
						type="button"
						className="settings-btn"
						disabled={!onReveal || !result}
						onClick={() => onReveal?.()}
					>
						Reveal in Explorer
					</button>
				</div>
				{truncated && (
					<p className="footer-dim diff-preview-note">
						Preview truncated (size limit)
					</p>
				)}
				<pre
					className="diff-preview-body"
					tabIndex={0}
				>
					{bodyText(result, loading)}
				</pre>
			</div>
		</div>
	)
}
