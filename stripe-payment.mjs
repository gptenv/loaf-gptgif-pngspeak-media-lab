export async function createStripeCheckout(env, request) {
  if (!env.STRIPE_SECRET_KEY) return Response.json({ error: 'Stripe is not configured.' }, { status: 503 });
  const body = new URLSearchParams({ mode:'payment', success_url:`${new URL(request.url).origin}/?checkout=success`, cancel_url:`${new URL(request.url).origin}/payments?checkout=cancelled`, 'line_items[0][price_data][currency]':'usd', 'line_items[0][price_data][unit_amount]':'5', 'line_items[0][price_data][product_data][name]':'Full media bundle audit', 'line_items[0][quantity]':'1', 'metadata[product]':'loaf-gptgif-pngspeak-media-lab' });
  const response=await fetch('https://api.stripe.com/v1/checkout/sessions',{method:'POST',headers:{Authorization:`Bearer ${env.STRIPE_SECRET_KEY}`,'Content-Type':'application/x-www-form-urlencoded'},body});
  const data=await response.json();
  if (!response.ok) return Response.json({error:data.error?.message||'Stripe request failed.'},{status:502});
  return Response.json({id:data.id,url:data.url});
}
