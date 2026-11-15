const ROWS = [
  { w: 62, sub: 44, hue: 18, selected: true },
  { w: 48, sub: 58, hue: 205, selected: true },
  { w: 70, sub: 36, hue: 150, kept: true },
  { w: 54, sub: 50, hue: 280 },
  { w: 44, sub: 40, hue: 40 },
]

/** Illustration of the in-page panel the live script opens. Decorative only. */
export default function PanelPreview() {
  return (
    <div className="preview" aria-hidden="true">
      <div className="preview-panel">
        <div className="pv-head">
          <span className="pv-mark">i</span>
          <div>
            <b>iTrace</b>
            <span>Synced just now</span>
          </div>
        </div>
        <div className="pv-stats">
          <div>
            <b>1,204</b>
            <span>Following</span>
          </div>
          <div>
            <b>1,087</b>
            <span>Followers</span>
          </div>
          <div className="hl">
            <b>143</b>
            <span>Don’t follow back</span>
          </div>
        </div>
        <div className="pv-tabs">
          <span className="on">Not following back</span>
          <span>Fans</span>
          <span>Mutual</span>
        </div>
        <ul className="pv-rows">
          {ROWS.map((row, i) => (
            <li key={i} className={row.selected ? 'sel' : ''}>
              <span className={`pv-check ${row.selected ? 'on' : ''}`} />
              <span className="pv-avatar" style={{ '--h': row.hue }} />
              <span className="pv-lines">
                <span style={{ width: `${row.w}%` }} />
                <span style={{ width: `${row.sub}%` }} />
              </span>
              <span className={`pv-star ${row.kept ? 'on' : ''}`}>★</span>
              <span className="pv-btn">Unfollow</span>
            </li>
          ))}
        </ul>
        <div className="pv-bar">
          <span>2 selected</span>
          <span className="pv-danger">Unfollow 2</span>
        </div>
      </div>
    </div>
  )
}
