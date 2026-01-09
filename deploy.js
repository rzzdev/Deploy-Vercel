const axios = require('axios');
const { Busboy } = require('busboy');

exports.handler = async (event, context) => {
    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: 'Method Not Allowed' };
    }

    try {
        const parsedData = await parseMultipartData(event);
        const { siteName, files } = parsedData;

        if (!siteName || !files || files.length === 0) {
            return {
                statusCode: 400,
                body: JSON.stringify({
                    success: false,
                    message: 'Nama situs dan file harus disertakan'
                })
            };
        }

        if (!/^[a-z0-9-]+$/.test(siteName)) {
            return {
                statusCode: 400,
                body: JSON.stringify({
                    success: false,
                    message: 'Nama situs hanya boleh mengandung huruf kecil, angka, dan tanda hubung'
                })
            };
        }

        const accessToken = process.env.VERCEL_ACCESS_TOKEN;

        if (!accessToken) {
            console.error('Vercel access token tidak dikonfigurasi.');
            return {
                statusCode: 500,
                body: JSON.stringify({
                    success: false,
                    message: 'ada kesalahan di bagian backend, harap bersabar (Konfigurasi Server Salah)'
                })
            };
        }

        // 1. Buat proyek baru di Vercel
        const createProjectResponse = await axios.post(
            'https://api.vercel.com/v9/projects',
            {
                name: siteName,
                framework: null // Biar Vercel yang mendeteksi
            },
            {
                headers: {
                    'Authorization': `Bearer ${accessToken}`,
                    'Content-Type': 'application/json'
                }
            }
        );

        const projectId = createProjectResponse.data.id;
        
        // 2. Siapkan file untuk di-deploy
        const filesToDeploy = [];
        for (const file of files) {
            // Vercel API membutuhkan konten file dalam format base64
            const base64Content = file.content.toString('base64');
            filesToDeploy.push({
                file: file.filename, // Nama file
                data: base64Content  // Konten file
            });
        }

        // 3. Buat deployment baru
        const deployResponse = await axios.post(
            `https://api.vercel.com/v13/deployments`,
            {
                name: siteName,
                project: projectId,
                files: filesToDeploy,
                target: 'production' // Langsung ke production
            },
            {
                headers: {
                    'Authorization': `Bearer ${accessToken}`,
                    'Content-Type': 'application/json'
                }
            }
        );

        if (deployResponse.data && deployResponse.data.url) {
            return {
                statusCode: 200,
                body: JSON.stringify({
                    success: true,
                    url: `https://${siteName}.vercel.app`, // URL produksi
                    message: 'Deploy berhasil'
                })
            };
        } else {
            throw new Error('Gagal mendeploy ke Vercel');
        }

    } catch (error) {
        console.error('Error during deployment:', error.response?.data || error.message);
        
        let errorMessage = 'ada kesalahan di bagian backend, harap bersabar';
        if (error.response) {
            // Handle error spesifik dari Vercel
            const vercelError = error.response.data;
            if (vercelError.error && vercelError.error.code === 'NAME_TAKEN') {
                errorMessage = 'Nama proyek sudah digunakan. Silakan pilih nama lain.';
            } else if (vercelError.error && vercelError.error.message) {
                errorMessage = vercelError.error.message;
            }
        } else if (error.message) {
            errorMessage = error.message;
        }

        return {
            statusCode: 500,
            body: JSON.stringify({
                success: false,
                message: errorMessage
            })
        };
    }
};

// Fungsi parsing multipart data (tidak berubah)
function parseMultipartData(event) {
    return new Promise((resolve, reject) => {
        const busboy = Busboy({ headers: event.headers });
        const result = {
            files: [],
            siteName: null
        };

        busboy.on('file', (fieldname, file, { filename, mimeType }) => {
            const chunks = [];
            file.on('data', data => chunks.push(data));
            file.on('end', () => {
                result.files.push({
                    filename,
                    content: Buffer.concat(chunks),
                    mimeType
                });
            });
        });

        busboy.on('field', (fieldname, value) => {
            if (fieldname === 'siteName') {
                result.siteName = value;
            }
        });

        busboy.on('error', error => reject(error));
        busboy.on('finish', () => resolve(result));

        busboy.end(Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'binary'));
    });
}