// Tells the site's owner about a level that shouldn't be there. They see it at `/admin`.
import { api } from '../convex/_generated/api.js';
import { errorText } from './cloud.js';
import { keepTrying, noConnection, refusalEnds } from './connection.js';
import { make } from './elements.js';
import { say } from './menu.js';
import { lastPlayer, openAs, signIn } from './session.js';

export function reportLevel({ page, title }) {
  const player = lastPlayer();
  if (!player) { signIn('report'); return; }
  const dialog = make('dialog', { 'aria-labelledby': 'report-heading', innerHTML: `
    <form>
      <h2 id="report-heading"></h2>
      <p>For a level that’s hurtful, copied or not OK for everyone. Only the site’s owner sees your report and your name.</p>
      <label class="field">What’s wrong with it?<textarea rows="3" maxlength="300" required autofocus></textarea></label>
      <p role="status"></p>
      <div class="actions"><button type="button">Cancel</button><button type="submit" class="primary">Send report</button></div>
    </form>` });
  const reason = dialog.querySelector('textarea'), send = dialog.querySelector('[type=submit]'), status = dialog.querySelector('[role=status]');
  dialog.querySelector('h2').textContent = `Report “${title}”`;
  dialog.querySelector('button').onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  // The page can hold the game, which has keys of its own.
  dialog.onkeydown = event => event.stopPropagation();
  dialog.onsubmit = async event => {
    event.preventDefault();
    send.disabled = reason.readOnly = true;
    status.textContent = '';
    try {
      // A report that arrives twice replaces itself. Closing the dialog gives up.
      const sent = await keepTrying(async () => {
        if (!dialog.isConnected) return false;
        const mine = await openAs(api.reports);
        if (mine?.user !== player) throw { data: 'Sign in first.' };
        await refusalEnds(mine.change('send', { page, reason: reason.value }));
        return true;
      }, () => { status.textContent = noConnection('Your report goes by itself once you’re connected.'); });
      if (!sent) return;
      dialog.close();
      say('Report sent. Thank you.');
    } catch (error) { send.disabled = reason.readOnly = false; status.textContent = errorText(error); reason.focus(); }
  };
  document.body.append(dialog);
  dialog.showModal();
}
