import { useId, useState } from 'react'
import type { CSSProperties } from 'react'
import './CampusMeetup.css'

// Roof footprints in percentages of the reference image, shared by the image and SVG overlay.
const buildings = [
  { name: 'GYM', shape: '23,6 36,7.5 34,19.5 21,18' },
  { name: 'ELEM BLDG', shape: '44,9 74,21 71,24 42,12' },
  { name: 'SAL BLDG', shape: '29,21 33,21.7 30,36 26,35' },
  { name: 'LINK', shape: '26,35 30,36 28,50.8 24,50' },
  { name: 'ALLIED BLDG', shape: '20,21 24,21.5 22,35.5 18,35 15.5,49.6 19,50 15,77 10,76 14,51 14.5,49 17,35' },
  { name: 'P.E AREA', shape: '36,27.5 50,28 49,33.5 35,32.6' },
  { name: 'G-PHYSLAB', shape: '29.5,49 59.5,51.2 59,54 29,52' },
  { name: 'LRAC', shape: '26,52 60.5,54.5 60,60.7 25.5,58' },
  { name: 'RTL BLDG', shape: '21,59.5 59,62.5 57,77.7 18.5,75.5' },
  { name: 'GLE BLDG', shape: '72,51 79,54.5 71,69.5 64,67' },
  { name: 'ACAD BLDG', shape: '71,42 94.5,57.5 91,61 67.5,45.5' },
  { name: 'NGE BLDG', shape: '47,78.5 58.5,79.7 56,89.5 45,89' },
  { name: 'Canteen', shape: '58,26.3 67,28.5 67.5,33.9 64,34.4 62,30.8 57,29.6' },
  { name: 'Study Area', shape: '64,34.6 67,35.2 64.7,43.7 62,43.2' },
]

const isGroundFloorPlace = (name: string) => name === 'Canteen' || name === 'Study Area'

/** Center of a building outline, in the same percentages as its shape. */
function centerOf(shape: string) {
  const points = shape.split(' ').map((point) => point.split(',').map(Number))
  return {
    x: points.reduce((sum, [x]) => sum + x, 0) / points.length,
    y: points.reduce((sum, [, y]) => sum + y, 0) / points.length,
  }
}

function parseMeetup(value = '') {
  const [building = '', floor = '', ...detail] = value.split(' · ')
  return { building: buildings.some((entry) => entry.name === building) ? building : '',
    floor, detail: detail.join(' · ') }
}

function CampusMap({ building, onSelect, disabled = false }: {
  building: string; onSelect?: (name: string) => void; disabled?: boolean
}) {
  const maskId = useId()
  const selected = buildings.find((entry) => entry.name === building)
  const center = selected ? centerOf(selected.shape) : null
  // Keep the label inside the map near the left and right edges.
  const anchor = center ? (center.x < 22 ? 0.15 : center.x > 78 ? 0.85 : 0.5) : 0.5
  return <section className="campus-map-inline" aria-label="Campus meetup map">
    <p className="campus-map-instruction">{onSelect ? 'Tap a building or meetup place to select it.' : 'Meetup location: ' + building}</p>
    <div className="campus-map-frame" role="region" aria-label="Campus map">
      <div className="campus-map-image">
        <img src="/campus-map.png" width="1086" height="1448" decoding="async" alt="Campus top view: GYM and ELEM at the top, SAL, LINK and ALLIED to the left, P.E AREA, G-PHYSLAB, LRAC and RTL in the center, ACAD and GLE to the right, and NGE at the bottom." />
        <svg className="campus-building-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Campus buildings">
          {selected && <>
            <mask id={maskId}>
              <rect width="100" height="100" fill="#fff" />
              <polygon points={selected.shape} fill="#000" />
            </mask>
            <rect className="campus-map-dim" width="100" height="100" mask={`url(#${maskId})`} />
          </>}
          {buildings.filter((entry) => onSelect || entry.name === building).map((entry) =>
            <polygon key={entry.name} points={entry.shape}
              className={`campus-building${building === entry.name ? ' selected' : ''}`}
              role={onSelect ? 'button' : 'img'} tabIndex={onSelect && !disabled ? 0 : undefined}
              aria-label={onSelect ? `Select ${entry.name}` : `Meetup at ${entry.name}`}
              aria-pressed={onSelect ? building === entry.name : undefined}
              aria-disabled={onSelect ? disabled : undefined}
              onClick={() => { if (onSelect && !disabled) onSelect(entry.name) }}
              onKeyDown={(event) => {
                if (onSelect && !disabled && (event.key === 'Enter' || event.key === ' ')) {
                  event.preventDefault()
                  onSelect(entry.name)
                }
              }}><title>{entry.name}</title></polygon>)}
          <text className="campus-place-label" x="62.5" y="30.3" textAnchor="middle">Canteen</text>
          <text className="campus-place-label" x="64.5" y="39.3" textAnchor="middle"
            transform="rotate(-77 64.5 39.3)">Study Area</text>
        </svg>
        {selected && center && <div className="campus-map-pins" aria-hidden="true">
          <span key={selected.name} className="campus-map-pin"
            style={{ left: `${center.x}%`, top: `${center.y}%`, '--anchor': anchor } as CSSProperties}>
            <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7m0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5" /></svg>
            {selected.name}
          </span>
        </div>}
      </div>
    </div>
    <p className="campus-map-selection" role="status">{building ? building + ' selected' : 'Choose a location on the map or from the list below.'}</p>
  </section>
}

export function CampusMeetupPicker({ defaultValue, disabled = false }: { defaultValue?: string; disabled?: boolean }) {
  const initial = parseMeetup(defaultValue)
  const [building, setBuilding] = useState(initial.building)
  const [floor, setFloor] = useState(initial.floor)
  const [detail, setDetail] = useState(initial.detail)
  const groundFloorPlace = isGroundFloorPlace(building)
  const selectedFloor = groundFloorPlace ? 'Ground floor' : floor
  const selectedDetail = groundFloorPlace ? '' : detail
  function selectPlace(name: string) {
    setBuilding(name)
    if (isGroundFloorPlace(name)) {
      setFloor('Ground floor')
      setDetail('')
    }
  }
  const helpId = useId()
  const location = building && selectedFloor.trim() ? [building, selectedFloor.trim(), selectedDetail.trim()].filter(Boolean).join(' · ') : ''
  return <fieldset className="campus-meetup" disabled={disabled}>
    <legend>Campus meetup location</legend>
    <CampusMap building={building} onSelect={selectPlace} disabled={disabled} />
    <label>Building or meetup place<select required value={building} onChange={(event) => selectPlace(event.target.value)}>
      <option value="">Choose a location</option>
      {buildings.map((entry) => <option key={entry.name} value={entry.name}>{entry.name}</option>)}
    </select></label>
    <label>Floor<input required type="text" maxLength={25} value={selectedFloor} readOnly={groundFloorPlace}
      onChange={(event) => setFloor(event.target.value)} pattern=".*\S.*"
      placeholder="e.g. Ground floor, 2nd floor" aria-describedby={helpId} /></label>
    <small id={helpId}>{groundFloorPlace ? 'This meetup place is on the ground floor. No room is needed.' : 'For an outdoor meetup, enter “Outside” and name a nearby landmark below.'}</small>
    <label>Room or landmark (optional)<input type="text" maxLength={65} value={selectedDetail} disabled={disabled || groundFloorPlace}
      onChange={(event) => setDetail(event.target.value)} placeholder={groundFloorPlace ? 'No room needed' : 'e.g. Room 201, main entrance, lobby'} /></label>
    <input type="hidden" name="meetup_spot" value={location} />
    <p className="campus-meetup-summary" role="status">{location ? `Meetup: ${location}` : 'Choose a building and specify the floor.'}</p>
  </fieldset>
}

export function MeetupLocation({ value }: { value: string }) {
  const { building } = parseMeetup(value)
  return <div className="campus-meetup-location">
    <span>{value}</span>
    {building && <CampusMap building={building} />}
  </div>
}
