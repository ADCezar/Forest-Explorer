import { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { fetchHeatmap, fetchDateRange, fetchAreaCompanies } from '../api/zebraApi';
import { fetchElevations } from '../api/elevationApi';
import Map from '../components/Map';
import { FileText, Calendar, MapPin, AlertTriangle, ArrowLeft } from 'lucide-react';
const Report = () => {
    const [searchParams] = useSearchParams();
    const [data, setData] = useState([]);
    const [loading, setLoading] = useState(true);
    const [stats, setStats] = useState(null);
    const [dateInfo, setDateInfo] = useState(null);
    const [estimatedTime, setEstimatedTime] = useState("");

    // Default BBOX if not in URL
    const bboxParam = searchParams.get('bbox') || "45.5,25.4,45.8,25.8";
    const bboxParts = bboxParam.split(',').map(Number);

    useEffect(() => {
        const loadReportData = async () => {
            setLoading(true);
            try {
                // Fetch date info
                const range = await fetchDateRange();
                setDateInfo(range);

                if (bboxParts.length !== 4 || bboxParts.some(n => isNaN(n))) {
                    setData([]);
                    setLoading(false);
                    return;
                }

                // Fetch basic data (Heatmap & Companies for Calibration)
                const features = await fetchHeatmap(bboxParts[0], bboxParts[1], bboxParts[2], bboxParts[3], range?.start, range?.end);

                // Estimare timp
                const count = features.length;
                let timeEst = "aprox. 10 secunde";
                if (count > 1200) timeEst = "aprox. 2 minute și 10 secunde";
                else if (count > 600) timeEst = "aprox. 1 minut și 10 secunde";
                setEstimatedTime(timeEst);

                // Fetch Companies ONLY for Avg Calculation
                const companies = await fetchAreaCompanies(bboxParts[0], bboxParts[1], bboxParts[2], bboxParts[3], range?.start, range?.end);

                const companyAvgVolumes = {};
                companies.forEach(comp => {
                    if (comp.transport_count > 0) companyAvgVolumes[comp.name] = comp.total_volume / comp.transport_count;
                });

                if (features.length > 0) {
                    const coords = features.map(f => ({
                        lat: f.geometry.coordinates[1],
                        lon: f.geometry.coordinates[0]
                    }));

                    const elevations = await fetchElevations(coords);

                    const combined = features.map((f, index) => ({
                        id: index,
                        lat: f.geometry.coordinates[1],
                        lon: f.geometry.coordinates[0],
                        elevation: elevations[index] || 0,
                        count: f.properties.point_count || 1,
                        top_operator: f.properties.top_operator || 'Operator Divers',
                        properties: f.properties
                    }));

                    combined.sort((a, b) => b.elevation - a.elevation);
                    setData(combined);

                    const highRisk = combined.filter(i => i.elevation > 800);

                    // HEATMAP AGGREGATION LOGIC (Synced with Dashboard)
                    const operatorStats = {};
                    highRisk.forEach(item => {
                        if (item.properties && item.properties.operators) {
                            item.properties.operators.forEach(op => {
                                if (op.role === 'emitent') {
                                    const avgVol = companyAvgVolumes[op.name] || 20;
                                    const estimatedVol = op.transports * avgVol;

                                    if (!operatorStats[op.name]) operatorStats[op.name] = { volume: 0 };
                                    operatorStats[op.name].volume += estimatedVol;
                                }
                            });
                        }
                    });

                    // Find Dominant Operator by VOLUME
                    let dominantOp = "N/A";
                    let maxVol = 0;
                    Object.entries(operatorStats).forEach(([op, stat]) => {
                        if (stat.volume > maxVol) {
                            maxVol = stat.volume;
                            dominantOp = op;
                        }
                    });

                    setStats({
                        totalPoints: combined.length,
                        highRiskCount: highRisk.length,
                        topOperator: dominantOp !== "N/A" ? `${dominantOp} (~${maxVol.toLocaleString(undefined, { maximumFractionDigits: 0 })} m³)` : "N/A",
                    });
                }
            } catch (error) {
                console.error("Failed to generate report:", error);
            } finally {
                setLoading(false);
            }
        };

        loadReportData();
    }, [bboxParam]);

    const formatDate = (dateStr) => {
        if (!dateStr) return '';
        const d = new Date(dateStr);
        return `${(d.getMonth() + 1).toString().padStart(2, '0')}.${d.getFullYear()}`;
    };

    return (
        <div className="min-h-screen bg-slate-50 p-8">
            <div className="max-w-4xl mx-auto bg-white shadow-2xl rounded-3xl overflow-hidden border border-slate-100">

                {/* Header Raport */}
                <div className="bg-slate-900 text-white p-8 relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-4 opacity-10">
                        <FileText size={128} />
                    </div>
                    <Link to="/dashboard" className="inline-flex items-center text-slate-300 hover:text-white mb-4 transition">
                        <ArrowLeft size={16} className="mr-2" /> Înapoi la Dashboard
                    </Link>
                    <h1 className="text-3xl font-bold mb-2">Raport de Investigație Forestieră</h1>
                    <p className="text-slate-400 font-mono text-sm">REF: {btoa(bboxParam).substring(0, 12)}... • GENERAT: {new Date().toLocaleDateString()}</p>
                </div>

                {loading ? (
                    <div className="p-20 text-center text-slate-400">
                        <div className="animate-spin text-4xl mb-4">⏳</div>
                        <p>Generăm raportul din datele publice SUMAL 2.0...</p>
                        {estimatedTime && (
                            <p className="text-sm mt-4 text-slate-500 font-medium">Timp estimat: <span className="text-orange-600 font-bold">{estimatedTime}</span></p>
                        )}
                    </div>
                ) : (
                    <div className="p-8 space-y-8">

                        {/* Rezumat raport */}
                        <div className="grid md:grid-cols-3 gap-6">
                            <div className="bg-orange-50 p-6 rounded-2xl border border-orange-100">
                                <div className="text-orange-600 mb-2"><AlertTriangle /></div>
                                <div className="text-2xl font-bold text-slate-800">{stats?.highRiskCount || 0}</div>
                                <div className="text-sm text-slate-600">Zone montane (&gt;800m)</div>
                            </div>
                            <div className="bg-blue-50 p-6 rounded-2xl border border-blue-100">
                                <div className="text-blue-600 mb-2"><MapPin /></div>
                                <div className="text-2xl font-bold text-slate-800">{stats?.totalPoints || 0}</div>
                                <div className="text-sm text-slate-600">Puncte identificate</div>
                            </div>
                            <div className="bg-emerald-50 p-6 rounded-2xl border border-emerald-100">
                                <div className="text-emerald-600 mb-2"><Calendar /></div>
                                <div className="text-2xl font-bold text-slate-800">
                                    {dateInfo ? `${formatDate(dateInfo.start)} - ${formatDate(dateInfo.end)}` : '...'}
                                </div>
                                <div className="text-sm text-slate-600">Perioada analizată</div>
                            </div>
                        </div>

                        {/* Harta statică */}
                        <div className="rounded-2xl overflow-hidden border border-slate-200 shadow-inner">
                            <Map
                                points={data}
                                center={[
                                    bboxParts[0] + (bboxParts[2] - bboxParts[0]) / 2,
                                    bboxParts[1] + (bboxParts[3] - bboxParts[1]) / 2
                                ]}
                            />
                        </div>

                        {/* Concluzii */}
                        <div className="prose max-w-none text-slate-600">
                            <h3 className="text-xl font-bold text-slate-800 mb-2">Concluzii Automate</h3>
                            <p>
                                În zona selectată (coordonate aproximative: {bboxParam}), au fost identificate <strong>{stats?.totalPoints}</strong> puncte de exploatare activă.
                                Dintre acestea, <strong>{stats?.highRiskCount}</strong> sunt situate la altitudini de peste 800m (Zone Montane), unde legislația impune restricții speciale pentru prevenirea eroziunii.
                            </p>
                            <p className="mt-2">
                                Operatorul cu cel mai mare impact estimat la altitudine mare este <strong>{stats?.topOperator}</strong>.
                                Recomandăm verificarea în teren a punctelor marcate cu roșu pe hartă.
                            </p>
                        </div>

                        {/* Footer Print & Share */}
                        <div className="border-t border-slate-100 pt-6 text-center text-xs text-slate-400 flex justify-between items-center">
                            <span>Forest Intelligence Explorer • Open Source Tool</span>
                            <div className="flex gap-2 print:hidden">
                                <button
                                    onClick={() => {
                                        navigator.clipboard.writeText(window.location.href);
                                        alert("Link copiat în clipboard!");
                                    }}
                                    className="bg-slate-100 hover:bg-slate-200 text-slate-600 px-4 py-2 rounded-lg transition font-bold"
                                >
                                    🔗 Share Link
                                </button>
                                <button onClick={() => window.print()} className="bg-slate-800 hover:bg-slate-700 text-white px-4 py-2 rounded-lg transition">
                                    🖨️ Tipărește Raport
                                </button>
                            </div>
                        </div>

                    </div>
                )}
            </div>
        </div>
    );
};

export default Report;
