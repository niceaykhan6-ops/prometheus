// Pure snapshot operations. No network or database access.
const categories=['Пивные напитки','Крупы и бобовые','Лимонады и холодные чаи','Вода','Энергетики','Соки и нектары','Бакалея','Сухие завтраки','Макароны и лапша','Чай и кофе','Консервация','Соусы','Специи и добавки','Молочная продукция','Сыры','Масло','Мясная продукция','Сладости','Рыбная продукция'];
const expenses=['Аренда','Электричество','Вода и отопление','Вода','Отопление','Охрана','Уборка','Вывоз мусора','Налоги и взносы','Банковские комиссии','Доставка','Связь','Хозяйственные расходы','Прочее'];
const units=['шт','кг','г','л','мл','упак'];
const check=(ok,msg)=>{if(!ok)throw new Error(msg)};
const str=(v,max=120)=>{check(typeof v==='string'&&v.trim()&&v.length<=max,'Invalid text');return v.trim()};
const qty=(v,u)=>{check(typeof v==='number'&&v>=0&&Number.isSafeInteger(Math.round(v*1000))&&Math.abs(v*1000-Math.round(v*1000))<1e-6&&(!['шт','упак'].includes(u)||Number.isInteger(v)),'Invalid quantity');return v};
const money=v=>{check(typeof v==='number'&&Number.isSafeInteger(v)&&v>=0,'Use integer kopecks');return v};
export function applyOperation(snapshot,op,a,now=new Date().toISOString()){
 const s=structuredClone(snapshot);check(['products','expenses','employees','suppliers','dailySales'].every(k=>Array.isArray(s[k])),'Invalid snapshot');
 const id=str(a.operation_id,80);check(/^[a-zA-Z0-9_-]{16,80}$/.test(id),'Invalid operation ID');
 if(s.products.some(p=>p.assistantOperationId===id||(p.stockHistory||[]).some(h=>h.assistantOperationId===id))||s.expenses.some(e=>e.assistantOperationId===id))throw Error('Operation already recorded');
 if(op==='add_product'){
 const name=str(a.name),category=str(a.category),unit=str(a.unit);check(categories.includes(category)&&units.includes(unit),'Invalid category or unit');
 const barcode=a.barcode===undefined?'':str(a.barcode,80);check(!s.products.some(p=>p.name.trim().toLowerCase()===name.toLowerCase()||(barcode&&p.barcode===barcode)),'Duplicate product');
 const code=String(Math.max(0,...s.products.map(p=>Number(p.code)||0))+1).padStart(4,'0');
 s.products.push({id:crypto.randomUUID(),code,name,category,unit,barcode,brand:'',flavor:'',volume:'',photo:'',cost:a.cost_kopecks===undefined?'':String(money(a.cost_kopecks)/100),price:a.price_kopecks===undefined?'':String(money(a.price_kopecks)/100),stock:a.stock===undefined?'':String(qty(a.stock,unit)),stockHistory:[],expiryLots:[],assistantOperationId:id});
 }else if(op==='set_stock'){
 const p=s.products.find(p=>p.id===a.product_id);check(p,'Product not found');check(!(p.expiryLots||[]).length,'Use app for products with expiry lots');
 const next=qty(a.quantity,p.unit),before=p.stock===''||p.stock==null?null:qty(Number(p.stock),p.unit);const note=str(a.note,300);
 let loss=0;if(before!==null&&next<before){loss=p.cost===''||p.cost==null?null:Math.round((before-next)*Number(p.cost)*100);if(!Number.isSafeInteger(loss)||loss<0)loss=null;}
 p.stock=String(next);p.stockHistory=[...(p.stockHistory||[]),{date:now,kind:'set',quantity:next,before,after:next,note,unit:p.unit,name:p.name,inventoryId:id,inventoryLoss:loss,assistantOperationId:id}];
 }else if(op==='add_expense'){
 const amount=money(a.amount_kopecks),category=str(a.category),note=str(a.note,300);check(amount>0&&expenses.includes(category)&&/^\d{4}-(0[1-9]|1[0-2])$/.test(a.month)&&typeof a.paid==='boolean','Invalid expense');
 s.expenses.push({date:now,amount,category,note,month:a.month,recipient:'',dueDay:null,regular:false,paid:a.paid?amount:0,payments:a.paid?[{date:now,amount}]:[],assistantOperationId:id});
 }else throw Error('Unsupported operation');
 return s;
}
export function stockSummary(snapshot){const totals={};let unknown=0;for(const p of snapshot.products){if(p.stock===''||p.stock==null||!units.includes(p.unit)||!Number.isFinite(Number(p.stock))||Number(p.stock)<0){unknown++;continue;}totals[p.unit]=Math.round(((totals[p.unit]||0)+Number(p.stock))*1000)/1000;}return {totals,unknown};}
