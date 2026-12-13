import {useEffect, useId, useRef, useState} from 'react'
import {trapFocus} from '../lib/focusTrap'

interface Props {
	title?: string
	initialName?: string
	onSubmit: (name: string) => void
	onClose: () => void
}

export default function LayoutNameModal({
	title = 'Save layout as…',
	initialName = '',
	onSubmit,
	onClose,
}: Props) {
	const [name, setName] = useState(initialName)
	const inputRef = useRef<HTMLInputElement>(null)
	const dialogRef = useRef<HTMLDivElement>(null)
	const titleId = useId()

	useEffect(() => {
		inputRef.current?.focus()
		inputRef.current?.select()
	}, [])

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') onClose()
		}
		window.addEventListener('keydown', onKey)
		return () => window.removeEventListener('keydown', onKey)
	}, [onClose])

	useEffect(() => {
		const el = dialogRef.current
		if (!el) return
		return trapFocus(el)
	}, [])

	const trimmed = name.replace(/\s+/g, ' ').trim()
	const canSave = trimmed.length > 0

	return (
		<div
			className="modal-backdrop"
			onMouseDown={onClose}
		>
			<div
				ref={dialogRef}
				className="modal"
				role="dialog"
				aria-modal="true"
				aria-labelledby={titleId}
				onMouseDown={e => e.stopPropagation()}
			>
				<div className="modal-header">
					<h2 id={titleId}>{title}</h2>
					<button
						type="button"
						onClick={onClose}
						aria-label="Close"
					>
						×
					</button>
				</div>
				<p className="footer-dim">
					Saves current tabs, splits, cwd, and shell profile per pane.
				</p>
				<form
					onSubmit={e => {
						e.preventDefault()
						if (!canSave) return
						onSubmit(trimmed)
					}}
				>
					<label className="wide">
						Name{' '}
						<input
							ref={inputRef}
							type="text"
							value={name}
							maxLength={48}
							placeholder="e.g. work"
							onChange={e => setName(e.target.value)}
						/>
					</label>
					<div className="settings-btn-row">
						<button
							type="button"
							className="settings-btn"
							onClick={onClose}
						>
							Cancel
						</button>
						<button
							type="submit"
							className="settings-btn"
							disabled={!canSave}
						>
							Save
						</button>
					</div>
				</form>
			</div>
		</div>
	)
}
