import { useState } from 'react';
import GlassButton from '../GlassButton';
import RememberNames from './RememberNames';

const platformName = { whatsapp: 'WhatsApp', telegram: 'Telegram', instagram: 'Instagram' };
const dateOrders = { dmy: 'Day-first', mdy: 'Month-first' };
const datePatterns = { dmy: 'DD/MM/YYYY', mdy: 'MM/DD/YYYY' };
const dateFormat = { day: 'numeric', month: 'long', year: 'numeric' };
const field = 'min-w-0 w-full max-w-full glass-field px-3 py-2.5 text-sm';
const card = 'min-w-0 w-full space-y-2 rounded-2xl border border-glass-divider p-3.5';
const timezones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [
  'America/Los_Angeles', 'America/New_York', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney', 'Europe/London', 'Europe/Paris',
];

function displayDate(time) {
  return new Date(time).toLocaleDateString('en-GB', { ...dateFormat, timeZone: 'UTC' });
}

function RowDetails({ count, label, loadPage, itemLabel = 'Line', timing = false }) {
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState('idle');
  if (count === 0) return null;

  async function loadMore() {
    if (status === 'loading') return;
    setStatus('loading');
    try {
      const page = await loadPage(rows.length);
      if (page.length) setRows((previous) => [...previous, ...page]);
      setStatus(page.length ? 'ready' : 'error');
    } catch {
      setStatus('error');
    }
  }

  return (
    <details className="text-xs text-cloud/75" onToggle={(event) => {
      if (event.currentTarget.open && status === 'idle') loadMore();
    }}>
      <summary className="cursor-pointer text-pink py-1.5">{label}</summary>
      {rows.length > 0 && (
        <ul className="list-disc space-y-1 pl-5">
          {rows.map(({ line, reason }) => (
            <li key={line}>
              {itemLabel} {line}.{' '}
              {timing ? (reason === 'ambiguous' ? 'This local time occurs twice.' : 'This local time was skipped.') : reason}
            </li>
          ))}
        </ul>
      )}
      <p role="status">{status === 'loading' ? 'Loading rows…' : ''}</p>
      {status === 'error' && <p role="alert">Couldn’t load the exclusion reasons.</p>}
      {rows.length < count && (rows.length > 0 || status === 'error') && (
        <button
          type="button"
          className="min-h-11 text-pink underline aria-disabled:opacity-60"
          aria-disabled={status === 'loading'}
          onClick={loadMore}
        >
          {status === 'error' ? 'Retry loading rows' : `Show more rows (${rows.length} of ${count})`}
        </button>
      )}
    </details>
  );
}

function WhatsAppDates({ file, revision, busy, onDateOrder, onRows }) {
  const { id, name, detectedOrder, order, exclusionCounts, dateSample, totalRows, timingExclusionCount } = file;
  const availableOrders = detectedOrder === 'iso' ? ['dmy'] : Object.keys(dateOrders);
  const selectedCount = order ? exclusionCounts[order] : 0;
  const highExclusion = selectedCount > 0 && selectedCount * 20 >= totalRows;
  return (
    <fieldset className={card}>
      <legend className="max-w-full px-1 text-sm font-semibold wrap-anywhere">{name}</legend>
      {detectedOrder === 'iso' ? (
        <p className="text-sm text-cloud/75">Year-first (ISO dates)</p>
      ) : (
        <label className="block text-sm">
          WhatsApp date order
          <select className={field} value={order ?? ''} disabled={busy} onChange={(event) => onDateOrder(id, event.target.value)}>
            {order === null && <option value="" disabled>Choose a date order</option>}
            {Object.entries(dateOrders).map(([value, label]) => (
              <option key={value} value={value}>{label} ({datePatterns[value]})</option>
            ))}
          </select>
        </label>
      )}
      {dateSample && (
        <p className="text-sm text-cloud/85">
          Export date <strong>{dateSample.written}</strong>
          {availableOrders.map((value) => (
            <span key={value} className="block">
              {dateOrders[value]} reads as {dateSample[value] === undefined ? 'an invalid date' : displayDate(dateSample[value])}.
            </span>
          ))}
        </p>
      )}
      {detectedOrder === 'conflict' && (
        <p className="text-xs text-amber-200">This file contains conflicting date orders. Choose how to interpret it.</p>
      )}
      {detectedOrder === 'ambiguous' && (
        <p className="text-xs text-cloud/70">The export is ambiguous. Day-first is the default.</p>
      )}
      {(detectedOrder === 'mdy' || detectedOrder === 'dmy') && (
        <p className="text-xs text-cloud/70">Detected {dateOrders[detectedOrder].toLowerCase()}.</p>
      )}
      <dl className="space-y-1 text-sm text-cloud/85">
        {availableOrders.map((value) => (
          <div key={value} className="flex flex-wrap justify-between gap-x-3">
            <dt>{detectedOrder === 'iso' ? 'Year-first' : dateOrders[value]}{order === value ? ' (selected)' : ''}</dt>
            <dd>{exclusionCounts[value].toLocaleString()} of {totalRows.toLocaleString()} rows excluded</dd>
          </div>
        ))}
      </dl>
      {highExclusion && <p role="alert" className="text-sm font-semibold text-amber-200">This choice excludes at least 5% of this file. Review the excluded rows before continuing.</p>}
      {availableOrders.map((value) => (
        <RowDetails
          key={`${revision}-${value}`}
          count={exclusionCounts[value]}
          label={`${detectedOrder === 'iso' ? 'Year-first' : dateOrders[value]} exclusion reasons`}
          loadPage={(offset) => onRows('date', id, value, offset)}
        />
      ))}
      {timingExclusionCount > 0 && (
        <>
          <p className="text-sm text-amber-200">
            {timingExclusionCount.toLocaleString()} {timingExclusionCount === 1 ? 'row has a' : 'rows have a'} skipped or repeated local time. These rows count on the calendar but are excluded from reply timing, gaps, and streak continuity.
          </p>
          <RowDetails
            key={revision}
            count={timingExclusionCount}
            label="Timing exclusion reasons"
            loadPage={(offset) => onRows('timing', id, undefined, offset)}
            timing
          />
        </>
      )}
    </fieldset>
  );
}

export default function ImportConfirmation({ pending, linked = false, replacing = false, busy = false, onOptions, onRows, onMapping, onRemember, onConfirm, onCancel }) {
  const { revision, timeZone, chats, dateFiles, telegramFiles, failures, canConfirm } = pending.preview;
  const excluded = dateFiles.reduce((total, file) => total + (file.exclusionCounts[file.order] ?? 0), 0)
    + telegramFiles.reduce((total, file) => total + file.excludedRowCount, 0);
  const confirmLabel = replacing ? 'Confirm replacement' : linked ? 'Link & Merge Platform' : pending.isBatch ? 'Confirm & Unify Chats' : 'Confirm & Explore';
  const choices = [...new Set([timeZone, 'UTC', ...timezones])];
  return (
    <div className="w-full space-y-4 text-left text-cloud" onClick={(event) => event.stopPropagation()}>
      {!linked && <h2 className="font-serif text-2xl font-semibold">Confirm chat import</h2>}
      {replacing && <p className="text-sm text-amber-200">This replaces the current export for {platformName[chats[0]?.platform]}.</p>}

      {linked ? <p className="text-sm text-cloud/80">Analysis timezone: {timeZone}</p> : (
        <label className="block text-sm">
          Analysis timezone
          <select className={field} value={timeZone} disabled={busy} onChange={(event) => onOptions({ timeZone: event.target.value })}>
            {choices.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
          </select>
        </label>
      )}

      {dateFiles.map((file) => (
        <WhatsAppDates
          key={file.id}
          file={file}
          revision={revision}
          busy={busy}
          onDateOrder={(id, order) => onOptions({ dateOrders: { ...pending.dateOrders, [id]: order } })}
          onRows={onRows}
        />
      ))}
      {telegramFiles.map((file) => (
        <fieldset className={card} key={file.id}>
          <legend className="max-w-full px-1 text-sm font-semibold wrap-anywhere">{file.name}</legend>
          {file.choices.length > 1 ? (
            <label className="block text-sm">
              Telegram conversation
              <select className={field} value={file.selected.id} disabled={busy} onChange={(event) => onOptions({ conversations: { ...pending.conversations, [file.id]: Number(event.target.value) } })}>
                {file.choices.map(({ id, name, count }) => <option key={id} value={id}>{name} · {count.toLocaleString()} records</option>)}
              </select>
            </label>
          ) : <p className="text-sm font-medium wrap-anywhere">{file.selected.name}</p>}
          <p className="text-sm text-cloud/75">
            {file.dateRange ? `${displayDate(file.dateRange.from)} – ${displayDate(file.dateRange.to)}` : 'No usable dates.'}
          </p>
          {file.excludedRowCount > 0 && (
            <p className="text-sm text-amber-200">
              {file.excludedRowCount.toLocaleString()} Telegram {file.excludedRowCount === 1 ? 'record' : 'records'} excluded.
            </p>
          )}
          <RowDetails
            key={revision}
            count={file.excludedRowCount}
            label="Telegram exclusion reasons"
            loadPage={(offset) => onRows('telegram', file.id, undefined, offset)}
            itemLabel="Record"
          />
        </fieldset>
      ))}

      {chats.filter(({ rawSenders }) => rawSenders.length === 2).map((chat) => (
        <fieldset key={chat.platform} className={card}>
          <legend className="px-1 text-sm font-semibold">{platformName[chat.platform]} participants</legend>
          <div className="grid grid-cols-2 gap-3">
            {['her', 'him'].map((role) => (
              <label key={role} className="block min-w-0 text-sm">
                {role === 'her' ? 'Her' : 'Him'}
                <select className={field} value={chat[role]} disabled={busy} onChange={(event) => onMapping(chat.platform, role, event.target.value)}>
                  {chat.rawSenders.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      {failures.length > 0 && (
        <ul role="alert" className="space-y-1 rounded-2xl border border-red-500/40 bg-red-950/45 p-3 text-sm text-red-200 wrap-anywhere">
          {failures.map((error, index) => <li key={index}>{error}</li>)}
        </ul>
      )}
      <div className="flex flex-col items-center gap-2 text-center">
        {excluded > 0 && <p className="text-sm text-cloud/85">Confirming accepts the partial import without {excluded.toLocaleString()} excluded {excluded === 1 ? 'row' : 'rows'}.</p>}
        <fieldset disabled={busy}>
          <RememberNames checked={pending.rememberNames} onChange={onRemember} />
        </fieldset>
        <GlassButton text={excluded > 0 ? (replacing ? 'Replace with partial import' : 'Confirm partial import') : confirmLabel} onClick={onConfirm} icon="sparkle" disabled={busy || !canConfirm} />
        {!busy && !linked && <button type="button" className="min-h-11 px-2 text-xs text-cloud/70 hover:text-cloud underline" onClick={onCancel}>Choose different files</button>}
      </div>
    </div>
  );
}
