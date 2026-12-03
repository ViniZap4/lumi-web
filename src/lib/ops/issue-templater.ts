// SPEC-PROJECTS §3.1 / P17: issue.create renders its template (the arg or
// the issues folder's rule) with SPEC-TEMPLATES plus {{key}}/{{project}}.
// Port of the template block of go/ops/projects.go planIssueCreate.
import { ErrInvalidArgs, errf } from './core.ts';
import { META_KEYS } from './meta.ts';
import { renderTemplate } from './template-render.ts';
import { ctxRule, normEOL, renderMeta, resolveTemplateFor, templateParts, templateVars } from './templates.ts';
import { registerIssueTemplater } from './projects.ts';

registerIssueTemplater({
  ruleTemplate(ctx, folder) {
    const r = ctxRule(ctx, folder);
    return r && r.template && (!r.kind || r.kind === 'note') ? r.template : '';
  },
  render(inp, ctx, arg, o) {
    const { path, note } = resolveTemplateFor(inp, arg, ctx);
    const { body: tb0, meta: tmeta, kind } = templateParts(path, note, ctx);
    if (kind !== 'markdown') throw errf(ErrInvalidArgs, `the template ${path} is not a markdown note`);
    const vars = templateVars(ctx, o.title, o.folder);
    const tb = normEOL(tb0).replaceAll('{{key}}', o.key).replaceAll('{{project}}', o.project);
    const body = renderTemplate(tb, vars).text;
    const meta: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(renderMeta(tmeta, vars))) if (META_KEYS.has(k)) meta[k] = v;
    return { path, body, meta };
  },
});
