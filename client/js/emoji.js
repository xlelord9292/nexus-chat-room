/**
 * emoji.js
 * ---------------------------------------------------------------------------
 * A compact emoji picker + `:shortcode:` replacement. No external emoji lib —
 * we ship a curated set that covers the common cases and keeps the bundle tiny.
 * ---------------------------------------------------------------------------
 */

import { $ } from './ui.js';

export const EMOJIS = [
  '😀','😁','😂','🤣','😃','😄','😅','😊','😇','🙂','😉','😍','🥰','😘','😜','🤪',
  '🤗','🤔','🤨','😐','😴','😌','😎','🥳','😏','😢','😭','😤','😡','🤯','😱','😨',
  '👍','👎','👏','🙌','🙏','💪','🤝','✌️','🤞','👌','🤙','👀','🧠','❤️','🧡','💛',
  '💚','💙','💜','🖤','🤍','💯','🔥','✨','⭐','🌟','💥','⚡','🎉','🎊','🎈','🏆',
  '🚀','💡','📌','🔒','🔑','💬','👋','🤖','👻','💀','🐛','🍕','☕','🍺','🎮','🎧',
];

const SHORTCODES = {
  ':)': '🙂', ':-)': '🙂', ':(': '🙁', ':D': '😄', ';)': '😉', ':P': '😛',
  '<3': '❤️', ':fire:': '🔥', ':100:': '💯', ':rocket:': '🚀', ':tada:': '🎉',
  ':thumbsup:': '👍', ':thumbsdown:': '👎', ':heart:': '❤️', ':eyes:': '👀',
  ':shrug:': '🤷', ':thinking:': '🤔', ':wave:': '👋', ':robot:': '🤖',
};

/** Replace textual shortcodes with emoji (used before sending). */
export function emojify(text) {
  let out = text;
  for (const [code, emoji] of Object.entries(SHORTCODES)) {
    out = out.split(code).join(emoji);
  }
  return out;
}

/** Build the picker grid once and toggle it near an anchor element. */
export function mountEmojiPicker(onPick) {
  const picker = $('#emoji-picker');
  if (!picker.dataset.built) {
    picker.innerHTML = EMOJIS.map((e) => `<button type="button" tabindex="-1">${e}</button>`).join('');
    picker.dataset.built = '1';
    picker.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (btn) onPick(btn.textContent);
    });
  }
  return {
    toggle(anchor) {
      if (!picker.classList.contains('hidden')) {
        picker.classList.add('hidden');
        return;
      }
      const r = anchor.getBoundingClientRect();
      picker.style.left = `${Math.min(r.left, window.innerWidth - 320)}px`;
      picker.style.bottom = `${window.innerHeight - r.top + 8}px`;
      picker.classList.remove('hidden');
    },
    hide() {
      picker.classList.add('hidden');
    },
    el: picker,
  };
}
