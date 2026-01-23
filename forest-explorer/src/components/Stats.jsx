import { PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer, Sector } from 'recharts';
import { useState } from 'react';

const renderActiveShape = (props) => {
    const { cx, cy, innerRadius, outerRadius, startAngle, endAngle, fill } = props;

    return (
        <g>
            <Sector
                cx={cx}
                cy={cy}
                innerRadius={innerRadius}
                outerRadius={outerRadius + 6}
                startAngle={startAngle}
                endAngle={endAngle}
                fill={fill}
            />
            <Sector
                cx={cx}
                cy={cy}
                startAngle={startAngle}
                endAngle={endAngle}
                innerRadius={innerRadius - 4}
                outerRadius={outerRadius + 10}
                fill={fill}
                opacity={0.2}
            />
        </g>
    );
};

const Stats = ({ data }) => {
    // Calculăm statistici reale din datele primite
    const total = data.length;
    const highRisk = data.filter(d => d.elevation > 800).length;
    const lowRisk = total - highRisk;
    const percentage = total > 0 ? Math.round((highRisk / total) * 100) : 0;

    // State pentru hover
    const [activeIndex, setActiveIndex] = useState(0);

    const onPieEnter = (_, index) => {
        setActiveIndex(index);
    };

    const chartData = [
        { name: 'Zone Montane (>800m)', value: highRisk },
        { name: 'Zone Joase (<800m)', value: lowRisk },
    ];

    const COLORS = ['#dc2626', '#22c55e']; // Roșu vs verde

    if (total === 0) return null;

    return (
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 flex flex-col items-center justify-center">

            {/* Chart */}
            <div className="relative w-full h-[250px] min-w-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                        <Pie
                            activeIndex={activeIndex}
                            activeShape={renderActiveShape}
                            data={chartData}
                            cx="50%"
                            cy="50%"
                            innerRadius={70}
                            outerRadius={90}
                            paddingAngle={4}
                            dataKey="value"
                            onMouseEnter={onPieEnter}
                        >
                            {chartData.map((entry, index) => (
                                <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} stroke="none" />
                            ))}
                        </Pie>
                        <Tooltip
                            contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                            itemStyle={{ fontSize: '12px', fontWeight: 'bold' }}
                        />
                        <Legend
                            verticalAlign="bottom"
                            align="center"
                            iconType="circle"
                            wrapperStyle={{ paddingTop: '20px' }}
                            formatter={(value, entry) => <span className="text-slate-600 font-medium ml-1">{value} ({entry.payload.value})</span>}
                        />
                    </PieChart>
                </ResponsiveContainer>

                {/* Text centrat, afișează procentul de risc montan */}
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none pb-8">
                    <span className="text-3xl font-bold text-slate-800">{percentage}%</span>
                    <span className="text-xs font-medium text-slate-400">Zone montane</span>
                </div>
            </div>

            <div className="mt-2 text-center text-sm text-slate-500 max-w-xs leading-relaxed">
                Din <b className="text-slate-800">{total}</b> puncte verificate, <b className="text-red-600">{highRisk}</b> sunt situate în ecosisteme montane protejate.
            </div>
        </div>
    );
};

export default Stats;