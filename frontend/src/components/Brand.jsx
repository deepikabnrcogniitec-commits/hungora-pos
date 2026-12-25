/** The Hungora mark with the product name. `tone` is the background it sits on. */
export default function Brand({ tone = 'dark', size = 34, compact }) {
  return (
    <div className={`brand brand-${tone}`}>
      <img src="/hungora-mark.svg" alt="" width={size} height={Math.round((size * 480) / 520)} />
      {!compact && (
        <div className="brand-text">
          <strong>H-smart Serve</strong>
          <span>by <img src="/hungora-wordmark.png" alt="Hungora" /></span>
        </div>
      )}
    </div>
  );
}
