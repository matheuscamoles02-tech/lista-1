// Node 24 has built-in fetch

async function setWebhook() {
    const token = '8550576701:AAHufVHfeSK8KdvBBjcsYMRA6-rN6jDvzik';
    const url = 'https://lista-parceira-bot.autoescalefy.workers.dev';

    try {
        const response = await fetch(`https://api.telegram.org/bot${token}/setWebhook?url=${url}`, {
            method: 'POST'
        });
        const data = await response.json();
        console.log(JSON.stringify(data, null, 2));
    } catch (error) {
        console.error('Error:', error);
    }
}

setWebhook();
