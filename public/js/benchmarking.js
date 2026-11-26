// Benchmarking-specific filtering
document.addEventListener('DOMContentLoaded', () => {
    const table = document.getElementById('dataTable');
    const tbody = table.querySelector('tbody');
    const allRows = Array.from(tbody.querySelectorAll('tr'));
    const typeFilter = document.getElementById('typeFilter');

    // Add type filter functionality
    typeFilter.addEventListener('change', (e) => {
        const selectedType = e.target.value;
        allRows.forEach(row => {
            if (!selectedType || row.dataset.type === selectedType) {
                row.style.display = '';
            } else {
                row.style.display = 'none';
            }
        });
    });

    // Initialize main table utilities
    initializeTable('dataTable', {
        searchInput: 'searchInput',
        stateFilter: 'stateFilter',
        rowsPerPage: 'rowsPerPage',
        pagination: true
    });
});
