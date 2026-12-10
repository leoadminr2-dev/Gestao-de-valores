/* Gestão de Valores: trabalhador de instalação sem cache de informações financeiras. */
self.addEventListener('install', function (event) { event.waitUntil(self.skipWaiting()); });
self.addEventListener('activate', function (event) { event.waitUntil(self.clients.claim()); });

/* Generic alert, never include associated member or financial details on lock screen. */
self.addEventListener('push',event=>{
 let data={};try{data=event.data?.json()||{};}catch{}
 const test=data.tag==='cx27-test',member=data.tag==='cx27-member';
 const tag=member?'cx27-member':typeof data.tag==='string'&&/^cx27-(?:test|review-[a-f0-9-]{36}|review)$/.test(data.tag)?data.tag:'cx27-review';
 event.waitUntil(self.registration.showNotification('Caixinha 2027',{body:test?'Notificações ativadas neste celular.':member?'Consulte seu calendário de pagamentos.':'Há comprovantes aguardando conferência. Toque para abrir a administração.',icon:'/icon.svg',tag,data:{url:member?'/caixinha-2027':'/gestao/2027#conferencia'}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const member=event.notification.tag==='cx27-member',target=new URL(member?'/caixinha-2027':'/gestao/2027#conferencia',self.location.origin).href;
 event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async windows=>{
  for(const win of windows){if((member?['/caixinha-2027']:['/gestao/2027','/gestao/2027/','/caixinha-2027/admin']).includes(new URL(win.url).pathname)){await win.focus();return win.navigate(target);}}
  return self.clients.openWindow(target);
 }));
});
