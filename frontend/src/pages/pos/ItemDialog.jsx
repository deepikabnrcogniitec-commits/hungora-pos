import { useState } from 'react';
import { ActionIcon, Button, Group, Modal, Stack, Text, TextInput, UnstyledButton } from '@mantine/core';
import { Check, Minus, Plus } from 'lucide-react';
import { price } from '../../lib/format';
import { linePrice } from './cart';

/** Size, add-ons, quantity and a note for one dish. */
export default function ItemDialog({ item, groups, line, onClose, onSave }) {
  const [variantId, setVariant] = useState(line?.variantId || item.variants.find((v) => v.isAvailable)?._id || null);
  const [picked, setPicked] = useState(line?.modifiers || []);
  const [quantity, setQty] = useState(line?.quantity || 1);
  const [notes, setNotes] = useState(line?.notes || '');
  const mine = groups.filter((g) => item.modifierGroups.includes(g._id));
  const count = (g) => g.options.filter((o) => picked.includes(o._id)).length;
  const short = mine.find((g) => count(g) < g.minSelect);
  const toggle = (g, o) => {
    if (picked.includes(o._id)) return setPicked(picked.filter((x) => x !== o._id));
    if (g.maxSelect === 1) return setPicked([...picked.filter((x) => !g.options.some((y) => y._id === x)), o._id]);
    if (g.maxSelect && count(g) >= g.maxSelect) return undefined;
    return setPicked([...picked, o._id]);
  };
  const draft = { item, variantId, modifiers: picked, quantity, notes };
  return (
    <Modal opened onClose={onClose} title={item.name} size="md">
      <form onSubmit={(e) => { e.preventDefault(); if (!short) onSave(draft); }}>
        <Stack gap="md">
          {item.description && <Text size="sm" c="gray.6">{item.description}</Text>}
          {item.variants.length > 0 && <fieldset className="opts"><legend>Size</legend>{item.variants.map((v) => <UnstyledButton key={v._id} type="button" disabled={!v.isAvailable} aria-pressed={variantId === v._id} className="opt" onClick={() => setVariant(v._id)}><span>{v.name}</span><b>{price(v.livePrice)}</b></UnstyledButton>)}</fieldset>}
          {mine.map((g) => (
            <fieldset key={g._id} className="opts"><legend>{g.name} <small>{g.minSelect ? `choose ${g.minSelect === g.maxSelect ? g.minSelect : `at least ${g.minSelect}`}` : g.maxSelect ? `up to ${g.maxSelect}` : 'optional'}</small></legend>
              {g.options.map((o) => <UnstyledButton key={o._id} type="button" disabled={!o.isAvailable} aria-pressed={picked.includes(o._id)} className="opt" onClick={() => toggle(g, o)}>{picked.includes(o._id) && <Check size={14} />}<span>{o.name}</span>{o.price > 0 && <b>+{price(o.price)}</b>}</UnstyledButton>)}
            </fieldset>
          ))}
          <TextInput label="Note for the kitchen" placeholder="Less spicy, no onion" value={notes} maxLength={200} onChange={(e) => setNotes(e.currentTarget.value)} />
          <Group justify="space-between">
            <Group gap={6}><ActionIcon variant="default" size={42} onClick={() => setQty(Math.max(1, quantity - 1))} aria-label="One less"><Minus size={18} /></ActionIcon><Text fw={700} fz="lg" w={36} ta="center">{quantity}</Text><ActionIcon variant="default" size={42} onClick={() => setQty(quantity + 1)} aria-label="One more"><Plus size={18} /></ActionIcon></Group>
            <Button type="submit" size="md" disabled={Boolean(short)} data-autofocus>{short ? `Choose ${short.name.toLowerCase()}` : `${line ? 'Update' : 'Add'} · ${price(linePrice(draft, groups) * quantity)}`}</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
