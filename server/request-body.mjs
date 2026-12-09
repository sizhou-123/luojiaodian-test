export async function readJsonBody(stream){
 const chunks=[];let size=0;
 for await(const chunk of stream){
  const bytes=typeof chunk==='string'?new TextEncoder().encode(chunk):new Uint8Array(chunk);
  size+=bytes.byteLength;if(size>12000)throw Error('请求过大');chunks.push(bytes);
 }
 const bytes=new Uint8Array(size);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw new SyntaxError('请求编码无效');}
 const value=JSON.parse(text||'{}');
 if(!value||Array.isArray(value)||typeof value!=='object')throw Error('请求应为 JSON 对象');
 return value;
}
