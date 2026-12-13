'use client';

/**
 * The centred line before the stage is ready (「穿针引线中…」): its closing dots step on so the page looks alive (still
 * under reduced motion). Screen readers get the message as written.
 */
export default function LoadingLine({ text }: { text: string }) {
  const lead = text.replace(/(…|\.{3})$/, '');
  return (
    <p className="loading-line" role="status">
      <span className="sr">{text}</span>
      <span aria-hidden="true">{lead}<span className="dots"><i>.</i><i>.</i><i>.</i></span></span>
    </p>
  );
}
