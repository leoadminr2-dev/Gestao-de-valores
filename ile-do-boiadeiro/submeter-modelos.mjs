// node ile-do-boiadeiro/submeter-modelos.mjs [--submit]
import { readFile } from 'node:fs/promises';

const manifest = JSON.parse(await readFile(new URL('./modelos-2027.json', import.meta.url), 'utf8'));
const templates = manifest.templates.map(row => row.submission);
const names = new Set();
for (const template of templates) {
  const { name, language, category, components } = template;
  const body = components.find(c => c.type === 'BODY');
  const header = components.find(c => c.type === 'HEADER');
  if (!/^ile_2027_[a-z0-9_]+$/.test(name) || names.has(name) || language !== 'pt_BR' ||
      category !== 'MARKETING' || !body?.text || body.text.length > 1024 ||
      header?.format !== 'IMAGE' || !header.example?.header_url?.[0]?.startsWith('https://static.wixstatic.com/media/')) {
    throw new Error('Modelo inválido ou duplicado: ' + name);
  }
  names.add(name);
}

async function submit() {
  const { ILE_YCLOUD_API_KEY: key, ILE_YCLOUD_WABA_ID: waba, ILE_YCLOUD_SENDER_NUMBER: phone } = process.env;
  if (!key || !/^\d+$/.test(waba ?? '') || !/^\+[1-9]\d{7,14}$/.test(phone ?? '')) {
    throw new Error('Configure ILE_YCLOUD_API_KEY, ILE_YCLOUD_WABA_ID e ILE_YCLOUD_SENDER_NUMBER.');
  }
  async function request(path, body, allowMissing = false) {
    const response = await fetch('https://api.ycloud.com/v2/whatsapp/' + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { 'X-API-Key': key, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    if (allowMissing && response.status === 404) return null;
    if (!response.ok) throw new Error('YCloud HTTP ' + response.status + ' em ' + path.split('/')[0]);
    return response.json();
  }
  const sender = await request('phoneNumbers/' + waba + '/' + encodeURIComponent(phone));
  if (sender.wabaId !== waba || sender.phoneNumber !== phone || sender.status !== 'CONNECTED') {
    throw new Error('O remetente configurado não foi confirmado como conectado nesta conta.');
  }
  console.log('Remetente confirmado: final ' + phone.slice(-4));
  for (const template of templates) {
    console.log('Consultando ' + template.name);
    const path = ['templates', waba, template.name, template.language].join('/');
    const existing = await request(path, undefined, true);
    const result = existing ?? await request('templates', { ...template, wabaId: waba });
    if (result.name !== template.name || result.language !== template.language ||
        result.wabaId !== waba || !result.status) throw new Error('Resposta inesperada para ' + template.name);
    const bodyText = obj => obj.components?.find(c => c.type === 'BODY')?.text;
    if (result.category !== template.category || bodyText(result) !== bodyText(template) ||
        result.components?.length !== template.components.length ||
        !result.components.some(c => c.type === 'HEADER' && c.format === 'IMAGE')) {
      throw new Error('Conteúdo divergente na YCloud: ' + template.name);
    }
    console.log(template.name, existing ? 'já cadastrado' : 'submetido', result.status);
  }
}

const args = process.argv.slice(2);
if (!args.length) console.log(templates.length + ' modelos validados localmente.');
else if (args.length === 1 && args[0] === '--submit') await submit();
else throw new Error('Use sem argumentos para validar ou com --submit para submeter.');
