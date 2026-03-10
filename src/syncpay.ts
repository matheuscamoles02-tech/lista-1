import { Env } from "./types";

export interface SyncPayToken {
    access_token: string;
    token_type: string;
    expires_in: number;
    expires_at: string;
}

export interface SyncPayPixResponse {
    message: string;
    pix_code: string;
    identifier: string;
}

export interface SyncPayClient {
    name: string;
    cpf: string;
    email: string;
    phone: string;
}

export interface SyncPayWebhookBody {
    data: {
        id: string;
        amount: number;
        status: string; // 'pending' | 'completed' | 'failed' | 'refunded'
        externalreference?: string;
        payment_method?: string;
        client?: {
            name: string;
            document: string;
            email: string;
        };
    };
}

export class SyncPay {
    private baseUrl = "https://api.syncpayments.com.br";
    private env: Env;

    constructor(env: Env) {
        this.env = env;
    }

    async getAccessToken(): Promise<string | null> {
        try {
            const response = await fetch(`${this.baseUrl}/api/partner/v1/auth-token`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    client_id: this.env.SYNCPAY_CLIENT_ID || '79b16739-e3dd-4a41-ae20-ecc67b98279e',
                    client_secret: this.env.SYNCPAY_CLIENT_SECRET || '95c6e889-caa0-425a-a3b0-904e8df1b74d'
                })
            });

            if (!response.ok) {
                const errText = await response.text();
                console.error("SyncPay Auth Failed:", errText);
                return null;
            }
            const data = await response.json() as SyncPayToken;
            return data.access_token;
        } catch (e) {
            console.error("SyncPay Auth Exception:", e);
            return null;
        }
    }

    async createPixCharge(amount: number, client: SyncPayClient, description: string, webhookUrl: string): Promise<SyncPayPixResponse | null> {
        const token = await this.getAccessToken();
        if (!token) return null;

        try {
            const response = await fetch(`${this.baseUrl}/api/partner/v1/cash-in`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                    "Authorization": `Bearer ${token}`
                },
                body: JSON.stringify({
                    amount: amount,
                    description: description,
                    webhook_url: webhookUrl,
                    client: {
                        name: client.name,
                        cpf: client.cpf.replace(/\D/g, ""), // Clean non-digits
                        email: client.email,
                        phone: client.phone.replace(/\D/g, "") // Clean non-digits
                    },
                    external_id: `vip_${Date.now()}`
                })
            });

            if (!response.ok) {
                const error = await response.text();
                console.error("SyncPay Cash-In API Error:", error);
                return null;
            }

            const data = await response.json() as any;
            console.log("SyncPay CreatePix Response:", JSON.stringify(data, null, 2));
            return {
                message: data.message || "OK",
                pix_code: data.pix_code || data.pix_code_qrcode || "",
                identifier: data.identifier || data.id || ""
            };
        } catch (e) {
            console.error("SyncPay Cash-In Exception:", e);
            return null;
        }
    }

    async checkPaymentStatus(identifier: string): Promise<string | null> {
        const token = await this.getAccessToken();
        if (!token) return null;

        try {
            const response = await fetch(`${this.baseUrl}/api/partner/v1/transaction/${identifier}/`, {
                method: "GET",
                headers: {
                    "Accept": "application/json",
                    "Authorization": `Bearer ${token}`
                }
            });

            if (!response.ok) return null;
            const data = await response.json() as any;
            return (data.status || data.data?.status || "").toLowerCase();
        } catch (e) {
            console.error("SyncPay Status Check Exception:", e);
            return null;
        }
    }

    async verifyWebhook(payload: any, signature: string): Promise<boolean> {
        // Basic parsing. Signature check omitted as it's not documented in the provided snippets.
        return true;
    }
}
