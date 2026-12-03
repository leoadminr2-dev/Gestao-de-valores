// Identificadores públicos conferidos no painel Meta do aplicativo Romeu.
export const waba = '1289107583412877';
const app = '1156843383483359';
const phoneId = '1472253825969581';
const sender = '15551503586';
async function graph(path, options = {}) {
  const token = process.env.ILE_META_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN;
  if (!token) throw Error('META_ACCESS_TOKEN_MISSING');
  const response = await fetch('https://graph.facebook.com/v25.0/' + path, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { Authorization: 'Bearer ' + token, ...options.headers }
  });
  if (!response.ok) {
    const detail = await response.json().catch(()=>({}));
    throw Error('META_HTTP_' + response.status + '_CODE_' + (Number(detail.error?.code)||0));
  }
  return response.json();
}
function post(path, body) {
  return graph(path, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
}
export async function verifySender() {
  const phones = await graph(waba + '/phone_numbers?fields=id,display_phone_number,verified_name');
  const phone = phones.data?.find(p => p.id === phoneId && p.display_phone_number?.replace(/\D/g,'') === sender);
  if (!phone) throw Error('ROMEU_SENDER_MISMATCH');
  return phone;
}
export async function findTemplate(name) {
  const result = await graph(waba + '/message_templates?fields=name,language,status,category,components&name=' + encodeURIComponent(name));
  if (!Array.isArray(result.data)) throw Error('INVALID_TEMPLATE_RESPONSE');
  return result.data.find(t => t.name === name && t.language === 'pt_BR');
}
export async function createTemplate(template) {
  const header = template.components.find(c=>c.type==='HEADER');
  const url = new URL(header.example.header_url[0]);
  if (url.origin !== 'https://static.wixstatic.com' || !url.pathname.startsWith('/media/')) throw Error('INVALID_IMAGE_URL');
  const image = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(30000)});
  if (!image.ok) throw Error('IMAGE_HTTP_' + image.status);
  const bytes = Buffer.from(await image.arrayBuffer());
  if (!bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) || bytes.length>5*1024*1024) throw Error('INVALID_PNG');
  const upload = await graph(app+'/uploads?file_type=image%2Fpng&file_length='+bytes.length,{method:'POST'});
  if (!upload.id?.startsWith('upload:')) throw Error('INVALID_UPLOAD_SESSION');
  const handle = await graph(upload.id,{method:'POST',headers:{file_offset:'0','Content-Type':'application/octet-stream'},body:bytes});
  if (!handle.h) throw Error('MEDIA_HANDLE_MISSING');
  return post(waba+'/message_templates',{...template,components:template.components.map(c=>c===header?{...c,example:{header_handle:[handle.h]}}:c)});
}
export async function sendTemplate(to,template) {
  const result = await post(phoneId+'/messages',{messaging_product:'whatsapp',to:to.replace(/^\+/,''),type:'template',template});
  const id=result.messages?.[0]?.id;
  if (!id) throw Error('MESSAGE_ID_MISSING');
  return {id};
}

export async function sendOwnerTest(reference) {
  const response = await post(phoneId+'/messages', {
    messaging_product:'whatsapp',to:'5521970338222',type:'text',
    biz_opaque_callback_data:reference,text:{body:'Axé em Dia'}
  });
  if (!response.messages?.[0]?.id) throw Error('MESSAGE_ID_MISSING');
  return response.messages[0].id;
}
