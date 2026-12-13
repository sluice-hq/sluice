'use client';

import { useId } from 'react';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import type { SchemaControl } from '@/lib/pipeline-definition';

const labelClass = 'grid gap-1.5 text-xs font-medium text-muted-foreground';
const hintClass = 'text-xs text-muted-foreground';

/** One setting of a processor, built from its config schema: checkbox, choice, list, number with slider, or text. */
export function ConfigControl({ name, schema, value, onChange }: {
  name: string; schema: SchemaControl; value: unknown; onChange: (value: unknown) => void;
}) {
  const hintId = useId();
  if (schema.type === 'boolean') {
    return (
      <label className="flex h-10 items-center gap-2 text-sm text-foreground">
        <input type="checkbox" className="size-4 accent-primary" checked={Boolean(value ?? schema.default)} onChange={(event) => onChange(event.target.checked)} />
        {name}
      </label>
    );
  }
  if (schema.enum) {
    return (
      <label className={labelClass}>
        {name}
        <NativeSelect value={String(value ?? schema.default ?? '')} onChange={(event) => onChange(event.target.value)}>
          {schema.enum.map((item) => <option key={String(item)} value={String(item)}>{String(item)}</option>)}
        </NativeSelect>
      </label>
    );
  }
  if (schema.type === 'array') {
    const items = Array.isArray(value) ? value : Array.isArray(schema.default) ? schema.default : [];
    return (
      <div className={labelClass}>
        <label className="grid gap-1.5">
          {name}
          <Input
            value={items.join(', ')}
            aria-describedby={hintId}
            placeholder="Comma-separated values"
            onChange={(event) => onChange(event.target.value.split(',').map((item) => item.trim()).filter(Boolean))}
          />
        </label>
        <span id={hintId} className={hintClass}>Separate values with commas.</span>
      </div>
    );
  }
  const numeric = schema.type === 'integer' || schema.type === 'number';
  if (numeric && schema.minimum !== undefined && schema.maximum !== undefined) {
    const current = Number(value ?? schema.default ?? schema.minimum);
    return (
      <fieldset className={labelClass}>
        <legend className="mb-1.5">{name}</legend>
        <div className="grid grid-cols-[1fr_6rem] items-center gap-3">
          <input
            aria-label={`${name} slider`} type="range" className="w-full accent-primary" min={schema.minimum} max={schema.maximum}
            value={current} aria-describedby={hintId} onChange={(event) => onChange(Number(event.target.value))}
          />
          <Input
            aria-label={`${name} number`} type="number" min={schema.minimum} max={schema.maximum} value={current}
            aria-describedby={hintId} onChange={(event) => onChange(Number(event.target.value))}
          />
        </div>
        <span id={hintId} className={hintClass}>From {schema.minimum} to {schema.maximum}</span>
      </fieldset>
    );
  }
  const range = numeric && (schema.minimum !== undefined || schema.maximum !== undefined)
    ? `${schema.minimum !== undefined ? `Minimum ${schema.minimum}` : ''}${schema.minimum !== undefined && schema.maximum !== undefined ? ', ' : ''}${schema.maximum !== undefined ? `maximum ${schema.maximum}` : ''}`
    : '';
  return (
    <div className={labelClass}>
      <label className="grid gap-1.5">
        {name}
        <Input
          type={numeric ? 'number' : 'text'} min={schema.minimum} max={schema.maximum} value={String(value ?? schema.default ?? '')}
          aria-describedby={range ? hintId : undefined} onChange={(event) => onChange(numeric ? Number(event.target.value) : event.target.value)}
        />
      </label>
      {range ? <span id={hintId} className={hintClass}>{range}</span> : null}
    </div>
  );
}
