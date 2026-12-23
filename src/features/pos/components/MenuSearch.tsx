import type { RefObject } from 'react'

import { PosIcon } from './PosIcon'

interface MenuSearchProps {
  value: string
  onChange: (value: string) => void
  voiceActive: boolean
  onVoiceToggle: () => void
  inputRef: RefObject<HTMLInputElement | null>
  showVoiceButton?: boolean
}

export function MenuSearch({
  value,
  onChange,
  voiceActive,
  onVoiceToggle,
  inputRef,
  showVoiceButton = true,
}: MenuSearchProps) {
  return (
    <div className="menu-search-row">
      <label className="menu-search">
        <PosIcon name="search" size={18} />
        <input
          ref={inputRef}
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Search dish, item code or shortcut..."
          aria-label="Search menu items"
        />
      </label>
      {showVoiceButton ? (
        <button
          type="button"
          className={`voice-button${voiceActive ? ' is-active' : ''}`}
          onClick={onVoiceToggle}
          aria-pressed={voiceActive}
          title="Voice Order (demo)"
        >
          <PosIcon name="mic" size={16} />
          <span>Voice Order</span>
        </button>
      ) : null}
    </div>
  )
}
