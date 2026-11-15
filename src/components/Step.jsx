export default function Step({ n, title, children }) {
  return (
    <li className="step">
      <span className="step-n" aria-hidden="true">
        {n}
      </span>
      <div className="step-body">
        <h3 className="step-title">{title}</h3>
        {children}
      </div>
    </li>
  )
}
